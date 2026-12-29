import { PublicPage, PublisherContact } from "@/components/public-page";
import { publisher } from "@/lib/publisher";

export const metadata = { title: "Mentions légales" };
export const dynamic = "force-dynamic";

/** Loi n° 2004-575 du 21 juin 2004 (LCEN), art. 1-1. */
export default function LegalNoticePage() {
  const p = publisher();
  return (
    <PublicPage title="Mentions légales">
      <section>
        <h2>Éditeur</h2>
        {p.name ? <PublisherContact /> : <p>L&apos;identité de l&apos;éditeur sera publiée ici avant l&apos;ouverture des ventes.</p>}
        {p.register && <p>{p.register}</p>}
        {p.vat && <p>TVA {p.vat}</p>}
        {p.phone && <p>Téléphone : <a href={`tel:${p.phone.replace(/[^+\d]/g, "")}`} className="text-accent underline">{p.phone}</a></p>}
        {p.director && <p>Directeur de la publication : {p.director}</p>}
      </section>
      <section>
        <h2>Hébergeur</h2>
        <p>Vercel Inc., 440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis. vercel.com</p>
      </section>
      <section>
        <h2>Contenu signalé</h2>
        <p>Un contenu illicite se signale au contact ci-dessus : indiquez l&apos;adresse de la page, le problème et vos coordonnées. Dans l&apos;application, le bouton « Signaler » fait la même chose.</p>
      </section>
      <section>
        <h2>Intelligence artificielle</h2>
        <p>BTP IA utilise l&apos;intelligence artificielle pour rédiger, résumer et créer des images. Ses réponses peuvent contenir des erreurs : relisez-les avant de les utiliser.</p>
      </section>
      <section>
        <h2>Cookies</h2>
        <p>Seulement ceux qui servent à vous connecter et à garder vos réglages. Aucun cookie de publicité ni de mesure d&apos;audience.</p>
      </section>
    </PublicPage>
  );
}
