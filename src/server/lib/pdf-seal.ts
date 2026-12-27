import "server-only";
import { createHash, generateKeyPairSync } from "node:crypto";
import forge from "node-forge";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString } from "pdf-lib";
import { eq } from "drizzle-orm";
import { withSystem } from "../db";
import { sealKeys } from "../db/schema";
import { decrypt, encrypt } from "./crypto";

/**
 * Cachet numérique des PDF (signature PKCS#7 détachée, RSA 2048 et SHA-256) avec interdiction de toute modification (DocMDP niveau 1).
 * Un lecteur comme Adobe Acrobat signale le moindre changement. Le certificat est émis par BTP IA pour elle-même :
 * il prouve que le fichier est intact, il n'est pas reconnu par un organisme extérieur.
 */

function createKey() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const key = forge.pki.privateKeyFromPem(privateKey);
  const cert = forge.pki.createCertificate();
  cert.publicKey = forge.pki.setRsaPublicKey(key.n, key.e);
  cert.serialNumber = `01${forge.util.bytesToHex(forge.random.getBytesSync(15))}`;
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 20 * 365.25 * 86_400_000);
  // Sans accent : la signature désigne le certificat par ce nom, octet pour octet.
  const name = [{ name: "commonName", value: "BTP IA - cachet de documents" }, { name: "organizationName", value: "BTP IA" }];
  cert.setSubject(name);
  cert.setIssuer(name);
  cert.setExtensions([{ name: "basicConstraints", cA: false }, { name: "keyUsage", critical: true, digitalSignature: true, nonRepudiation: true }]);
  cert.sign(key, forge.md.sha256.create());
  return { certificate: forge.pki.certificateToPem(cert), privateKey };
}

async function sealKey() {
  const get = () => withSystem((tx) => tx.select().from(sealKeys).where(eq(sealKeys.id, 1)));
  let [k] = await get();
  if (!k) {
    // Premier usage : deux demandes simultanées gardent la même clé.
    const fresh = createKey();
    await withSystem((tx) => tx.insert(sealKeys).values({ certificate: fresh.certificate, privateKey: encrypt(fresh.privateKey) }).onConflictDoNothing());
    [k] = await get();
  }
  return { cert: forge.pki.certificateFromPem(k.certificate), key: forge.pki.privateKeyFromPem(decrypt(k.privateKey)) };
}

/** Empreinte du certificat, imprimée dans le dossier de preuve. */
export async function sealFingerprint() {
  const { cert } = await sealKey();
  return createHash("sha256").update(Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), "binary")).digest("hex");
}

const HEX = 12_000; // place réservée à la signature, en caractères hexadécimaux
const HOLE = 9_999_999_999;

export async function sealPdf(pdf: PDFDocument, at: Date, reason: string): Promise<Buffer> {
  const { cert, key } = await sealKey();
  const { context: c, catalog } = pdf;
  const page = pdf.getPage(0);
  const range = PDFArray.withContext(c);
  for (const n of [0, HOLE, HOLE, HOLE]) range.push(PDFNumber.of(n));
  const sig = c.register(
    c.obj({
      Type: "Sig",
      Filter: "Adobe.PPKLite",
      SubFilter: "adbe.pkcs7.detached",
      ByteRange: range,
      Contents: PDFHexString.of("0".repeat(HEX)),
      M: PDFString.fromDate(at),
      Name: PDFHexString.fromText("BTP IA"),
      Reason: PDFHexString.fromText(reason),
      Reference: [{ Type: "SigRef", TransformMethod: "DocMDP", TransformParams: { Type: "TransformParams", P: 1, V: "1.2" } }],
    }),
  );
  const field = c.register(c.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", Rect: [0, 0, 0, 0], F: 132, T: PDFString.of("Cachet"), V: sig, P: page.ref }));
  page.node.addAnnot(field);
  const form = catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  if (form) throw new Error("Document déjà pourvu d'un formulaire");
  catalog.set(PDFName.of("AcroForm"), c.obj({ SigFlags: 3, Fields: [field] }));
  catalog.set(PDFName.of("Perms"), c.obj({ DocMDP: sig }));

  const out = Buffer.from(await pdf.save({ useObjectStreams: false }));
  const start = out.indexOf(`<${"0".repeat(HEX)}>`);
  const end = start + HEX + 2;
  const mark = `${HOLE} ${HOLE} ${HOLE}`;
  const at0 = out.lastIndexOf(mark, start) >= 0 ? out.lastIndexOf(mark, start) : out.indexOf(mark);
  if (start < 0 || at0 < 0) throw new Error("Cachet impossible : emplacement introuvable");
  out.write(`${start} ${end} ${out.length - end}`.padEnd(mark.length), at0, "latin1");

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(Buffer.concat([out.subarray(0, start), out.subarray(end)]).toString("binary"));
  p7.addCertificate(cert);
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: at as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  const der = forge.util.bytesToHex(forge.asn1.toDer(p7.toAsn1()).getBytes());
  if (der.length > HEX) throw new Error("Cachet trop long");
  out.write(der, start + 1, "latin1");
  return out;
}
