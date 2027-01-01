import "server-only";
import { roundCents } from "@/lib/format";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { AFRelationship, PDFHexString, PDFName, PDFString, type PDFDocument } from "pdf-lib";
import type { BillingPdfInput } from "./billing-pdf";
import { exemptText, mentions, reverseText } from "@/lib/legal-mentions";

/**
 * Factur-X 1.0, profil EN 16931 (norme européenne de facture électronique).
 * Le XML CII est joint au PDF, qui est déclaré PDF/A-3B (polices intégrées, profil sRGB, métadonnées XMP).
 * La transmission à l'administration passera par une plateforme agréée (PA), qui accepte ce format.
 */

const TYPE_CODE: Partial<Record<BillingPdfInput["type"], string>> = { invoice: "380", final: "380", progress: "380", deposit: "386", credit_note: "381" };
export const facturxSupported = (d: BillingPdfInput) => !d.draft && !!d.number && !!TYPE_CODE[d.type] && !!d.company.siret;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const amt = (cents: number) => (cents / 100).toFixed(2);
const day = (iso: string) => iso.slice(0, 10).replace(/-/g, "");
const qty = (n: number) => String(Math.round(n * 10000) / 10000);

/** Unités courantes du BTP → codes UN/ECE recommandation 20. */
const UNIT: Record<string, string> = { u: "C62", unite: "C62", pce: "H87", piece: "H87", forfait: "LS", ens: "LS", ensemble: "LS", m2: "MTK", "m²": "MTK", m3: "MTQ", "m³": "MTQ", ml: "MTR", m: "MTR", h: "HUR", heure: "HUR", j: "DAY", jour: "DAY", kg: "KGM", t: "TNE", l: "LTR", km: "KMT" };
const unitCode = (u: string) => UNIT[u.trim().toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f.]/g, "")] ?? "C62";

/** « 12 rue X, 69007 Lyon » → ligne, code postal, ville (meilleur effort sur une adresse saisie d'un bloc). */
function splitAddress(address: string | null) {
  const a = (address ?? "").replace(/\s+/g, " ").trim();
  const m = a.match(/^(.*?)[,\s]*\b(\d{5})\s+([^,]+)$/);
  return m ? { line: m[1].trim(), postcode: m[2], city: m[3].trim() } : { line: a, postcode: "", city: "" };
}

function address(line: string, postcode: string, city: string) {
  return `<ram:PostalTradeAddress>${postcode ? `<ram:PostcodeCode>${esc(postcode)}</ram:PostcodeCode>` : ""}${line ? `<ram:LineOne>${esc(line)}</ram:LineOne>` : ""}${city ? `<ram:CityName>${esc(city)}</ram:CityName>` : ""}<ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>`;
}

export function buildFacturXml(d: BillingPdfInput): string {
  const exempt = !!d.company.legal.vatExempt;
  // Un avoir est exprimé en montants positifs avec le code 381.
  const sign = d.type === "credit_note" && d.totals.totalHtCents < 0 ? -1 : 1;
  const reverse = !exempt && !!d.reverseCharge;
  const cat = (rate: number) => (exempt ? "E" : reverse ? "AE" : rate === 0 ? "Z" : "S");
  const exemption = exempt ? `<ram:ExemptionReason>${exemptText(d.issueDate)}</ram:ExemptionReason>` : reverse ? `<ram:ExemptionReason>${reverseText(d.issueDate)}</ram:ExemptionReason>` : "";
  const exemptionCode = exempt ? `<ram:ExemptionReasonCode>VATEX-FR-FRANCHISE</ram:ExemptionReasonCode>` : reverse ? `<ram:ExemptionReasonCode>VATEX-FR-AE</ram:ExemptionReasonCode>` : "";

  const lines = d.lines.map((l, i) => {
    const lineHt = roundCents(l.quantity * l.unitPriceCents) * sign;
    const rate = exempt ? 0 : l.vatRate;
    // Prix unitaire positif ; le signe passe par la quantité (remises, moins-values).
    const price = Math.abs(l.unitPriceCents);
    const q = l.quantity * sign * Math.sign(l.unitPriceCents || 1);
    return `<ram:IncludedSupplyChainTradeLineItem><ram:AssociatedDocumentLineDocument><ram:LineID>${i + 1}</ram:LineID></ram:AssociatedDocumentLineDocument><ram:SpecifiedTradeProduct><ram:Name>${esc(l.label.slice(0, 500))}</ram:Name></ram:SpecifiedTradeProduct><ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${amt(price)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement><ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="${unitCode(l.unit)}">${qty(q)}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery><ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>${cat(rate)}</ram:CategoryCode><ram:RateApplicablePercent>${rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${amt(lineHt)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement></ram:IncludedSupplyChainTradeLineItem>`;
  });

  const breakdown = exempt ? [{ rate: 0, baseCents: d.totals.totalHtCents }] : d.totals.vatBreakdown;
  const taxes = breakdown.map((b) => {
    const base = b.baseCents * sign;
    const vat = exempt ? 0 : roundCents((b.baseCents * b.rate) / 100) * sign;
    return `<ram:ApplicableTradeTax><ram:CalculatedAmount>${amt(vat)}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode>${exemption}<ram:BasisAmount>${amt(base)}</ram:BasisAmount><ram:CategoryCode>${cat(b.rate)}</ram:CategoryCode>${exemptionCode}<ram:RateApplicablePercent>${exempt ? 0 : b.rate}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`;
  });

  const ht = d.totals.totalHtCents * sign;
  const vat = (exempt ? 0 : d.totals.totalVatCents) * sign;
  const seller = splitAddress(d.company.address);
  const siren = (d.company.siret ?? "").replace(/\s/g, "").slice(0, 9);
  const iban = d.company.legal.iban?.replace(/\s/g, "").toUpperCase();
  const buyerId = d.client.siret?.replace(/\s/g, "").slice(0, 9);
  const notes = [d.title, d.company.legal.latePenaltyRate ? `Pénalités de retard : ${d.company.legal.latePenaltyRate}. Indemnité forfaitaire pour frais de recouvrement : 40 €.` : null, d.company.legal.insurer ? `Assurance décennale : ${d.company.legal.insurer}${d.company.legal.insurancePolicy ? `, police ${d.company.legal.insurancePolicy}` : ""}.` : null, d.place && `Lieu des travaux : ${d.place}`, ...mentions({ type: d.type, company: d.company, client: d.client, place: d.place ?? null, doc: d.doc ?? {}, lines: d.lines, totalHtCents: d.totals.totalHtCents, reverseCharge: !!d.reverseCharge })].filter(Boolean) as string[];

  // Norme XP Z12-014, cas n° 26 : la retenue reste dans le montant à payer, une note ABU « clause de réserve » la signale.
  const retention = d.retentionCents ? `<ram:IncludedNote><ram:Content>Clause de réserve : retenue de garantie de ${amt(d.retentionCents)} EUR, comprise dans le total TTC, à verser un an après la réception des travaux.</ram:Content><ram:SubjectCode>ABU</ram:SubjectCode></ram:IncludedNote>` : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100">
<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>
<rsm:ExchangedDocument><ram:ID>${esc(d.number!)}</ram:ID><ram:TypeCode>${TYPE_CODE[d.type]}</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="102">${day(d.issueDate!)}</udt:DateTimeString></ram:IssueDateTime>${notes.map((n) => `<ram:IncludedNote><ram:Content>${esc(n)}</ram:Content></ram:IncludedNote>`).join("")}${retention}</rsm:ExchangedDocument>
<rsm:SupplyChainTradeTransaction>
${lines.join("\n")}
<ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>${esc(d.company.name)}</ram:Name><ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${esc(siren)}</ram:ID></ram:SpecifiedLegalOrganization>${address(seller.line, seller.postcode, seller.city)}${d.company.email ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${esc(d.company.email)}</ram:URIID></ram:URIUniversalCommunication>` : ""}${d.company.vatNumber && !exempt ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${esc(d.company.vatNumber.replace(/\s/g, ""))}</ram:ID></ram:SpecifiedTaxRegistration>` : `<ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">${esc((d.company.siret ?? "").replace(/\s/g, ""))}</ram:ID></ram:SpecifiedTaxRegistration>`}</ram:SellerTradeParty><ram:BuyerTradeParty><ram:Name>${esc(d.client.name)}</ram:Name>${buyerId ? `<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${esc(buyerId)}</ram:ID></ram:SpecifiedLegalOrganization>` : ""}${address(d.client.address ?? "", d.client.postalCode ?? "", d.client.city ?? "")}${d.client.email ? `<ram:URIUniversalCommunication><ram:URIID schemeID="EM">${esc(d.client.email)}</ram:URIID></ram:URIUniversalCommunication>` : ""}${d.client.vatNumber ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${esc(d.client.vatNumber)}</ram:ID></ram:SpecifiedTaxRegistration>` : ""}</ram:BuyerTradeParty></ram:ApplicableHeaderTradeAgreement>
<ram:ApplicableHeaderTradeDelivery/>
<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>${iban ? `<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>58</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>${esc(iban)}</ram:IBANID></ram:PayeePartyCreditorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>` : ""}${taxes.join("")}${d.type !== "credit_note" ? `<ram:SpecifiedTradePaymentTerms><ram:Description>Paiement à ${d.paymentTermsDays} jours</ram:Description>${d.dueDate ? `<ram:DueDateDateTime><udt:DateTimeString format="102">${day(d.dueDate)}</udt:DateTimeString></ram:DueDateDateTime>` : ""}</ram:SpecifiedTradePaymentTerms>` : ""}<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${amt(ht)}</ram:LineTotalAmount><ram:TaxBasisTotalAmount>${amt(ht)}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">${amt(vat)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${amt(ht + vat)}</ram:GrandTotalAmount><ram:DuePayableAmount>${amt(ht + vat)}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>${d.type === "credit_note" && d.creditedNumber ? `<ram:InvoiceReferencedDocument><ram:IssuerAssignedID>${esc(d.creditedNumber)}</ram:IssuerAssignedID></ram:InvoiceReferencedDocument>` : ""}</ram:ApplicableHeaderTradeSettlement>
</rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;
}

let icc: Uint8Array | null = null;
const sRgbProfile = () => (icc ??= new Uint8Array(readFileSync(path.join(process.cwd(), "assets/pdf/sRGB-v2-micro.icc"))));

const xmpProp = (name: string, description: string) =>
  `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${description}</pdfaProperty:description></rdf:li>`;

/** Joint le XML et ajoute ce qu'exige PDF/A-3B : XMP, OutputIntent sRGB, identifiant de fichier. */
export async function makeFacturX(pdf: PDFDocument, xml: string, meta: { title: string; author: string; date: Date }) {
  const date = new Date(Math.floor(meta.date.getTime() / 1000) * 1000);
  const iso = date.toISOString().replace(/\.\d{3}Z$/, "Z");
  pdf.setTitle(meta.title);
  pdf.setAuthor(meta.author);
  pdf.setCreator("BTP IA");
  pdf.setProducer("BTP IA");
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);

  await pdf.attach(new TextEncoder().encode(xml), "factur-x.xml", { mimeType: "text/xml", description: "Factur-X", creationDate: date, modificationDate: date, afRelationship: AFRelationship.Alternative });

  const xmp = `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${esc(meta.title)}</rdf:li></rdf:Alt></dc:title><dc:creator><rdf:Seq><rdf:li>${esc(meta.author)}</rdf:li></rdf:Seq></dc:creator></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>BTP IA</xmp:CreatorTool><xmp:CreateDate>${iso}</xmp:CreateDate><xmp:ModifyDate>${iso}</xmp:ModifyDate></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>BTP IA</pdf:Producer></rdf:Description>
<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${xmpProp("DocumentFileName", "name of the embedded XML invoice file")}${xmpProp("DocumentType", "INVOICE")}${xmpProp("Version", "The actual version of the Factur-X XML schema")}${xmpProp("ConformanceLevel", "The conformance level of the embedded Factur-X data")}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;
  const ctx = pdf.context;
  const metadata = ctx.stream(new TextEncoder().encode(xmp), { Type: "Metadata", Subtype: "XML" });
  pdf.catalog.set(PDFName.of("Metadata"), ctx.register(metadata));

  const profile = ctx.stream(sRgbProfile(), { N: 3 });
  const intent = ctx.obj({ Type: "OutputIntent", S: "GTS_PDFA1", OutputConditionIdentifier: PDFString.of("sRGB"), Info: PDFString.of("sRGB IEC61966-2.1"), DestOutputProfile: ctx.register(profile) });
  pdf.catalog.set(PDFName.of("OutputIntents"), ctx.obj([ctx.register(intent)]));

  const id = createHash("md5").update(xml).update(iso).digest("hex");
  ctx.trailerInfo.ID = ctx.obj([PDFHexString.of(id), PDFHexString.of(id)]);
}
