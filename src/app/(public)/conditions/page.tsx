import { PublicPage } from "@/components/public-page";
import { PrintButton } from "@/components/print-button";
import { TermsText } from "@/components/terms-text";
import { currentTerms } from "@/server/services/terms";
import { dateFr } from "@/lib/format";
import { TERMS_VERSION } from "@/lib/terms";

export const metadata = { title: "Conditions et contrat de données" };
export const dynamic = "force-dynamic";

export default function TermsPage() {
  return (
    <PublicPage title="Conditions et contrat de données" intro={`Version du ${dateFr(TERMS_VERSION)}.`}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 print:hidden">
        <a href="#conditions" className="text-accent underline">Conditions</a>
        <a href="#donnees" className="text-accent underline">Contrat de données</a>
        <PrintButton />
      </div>
      <TermsText parts={currentTerms()} />
    </PublicPage>
  );
}
