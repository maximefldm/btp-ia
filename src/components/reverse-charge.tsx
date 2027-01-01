/** Case « sous-traitance » : autoliquidation de la TVA (art. 283-2 nonies du CGI). */
export function ReverseCharge({ defaultChecked }: { defaultChecked?: boolean }) {
  return (
    <label className="flex items-start gap-2 rounded-lg border border-line px-3 py-2 text-sm">
      <input type="checkbox" name="reverseCharge" value="1" defaultChecked={defaultChecked} className="mt-1" />
      <span>
        <span className="font-medium">Je suis sous-traitant : TVA autoliquidée</span>
        <span className="block text-xs text-muted">Pour des travaux de construction faits pour une autre entreprise du bâtiment. La TVA passe à 0 et la mention obligatoire s&apos;ajoute au document.</span>
      </span>
    </label>
  );
}
