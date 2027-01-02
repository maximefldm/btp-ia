/** Serveurs des boîtes mail courantes en France : la personne choisit un nom, pas une adresse de serveur. */
export interface MailHost { key: string; name: string; imap: string; smtp: string; /** Adresses reconnues. */ domains?: string[]; help: string; link?: string }
const SAME = "C'est le mot de passe de votre boîte mail.";
const APP = (who: string) => `${who} demande un mot de passe d'application : il se crée en une minute, et se retire quand vous voulez.`;
export const MAIL_HOSTS: MailHost[] = [
  { key: "gmail", name: "Gmail", imap: "imap.gmail.com", smtp: "smtp.gmail.com", domains: ["gmail.com", "googlemail.com"], help: APP("Google"), link: "https://myaccount.google.com/apppasswords" },
  { key: "orange", name: "Orange, Wanadoo", imap: "imap.orange.fr", smtp: "smtp.orange.fr", domains: ["orange.fr", "wanadoo.fr"], help: SAME },
  { key: "free", name: "Free", imap: "imap.free.fr", smtp: "smtp.free.fr", domains: ["free.fr"], help: SAME },
  { key: "sfr", name: "SFR", imap: "imap.sfr.fr", smtp: "smtp.sfr.fr", domains: ["sfr.fr", "neuf.fr", "cegetel.net"], help: SAME },
  { key: "laposte", name: "La Poste", imap: "imap.laposte.net", smtp: "smtp.laposte.net", domains: ["laposte.net"], help: SAME },
  { key: "yahoo", name: "Yahoo", imap: "imap.mail.yahoo.com", smtp: "smtp.mail.yahoo.com", domains: ["yahoo.fr", "yahoo.com", "ymail.com"], help: APP("Yahoo"), link: "https://login.yahoo.com/account/security" },
  { key: "ovh", name: "OVH", imap: "ssl0.ovh.net", smtp: "ssl0.ovh.net", help: SAME },
  { key: "ionos", name: "Ionos", imap: "imap.ionos.fr", smtp: "smtp.ionos.fr", help: SAME },
  { key: "hostinger", name: "Hostinger", imap: "imap.hostinger.com", smtp: "smtp.hostinger.com", help: SAME },
];
export const hostOf = (email: string) => { const d = email.toLowerCase().split("@")[1]?.trim(); return d ? MAIL_HOSTS.find((h) => h.domains?.includes(d)) : undefined; };
/** Microsoft n'accepte plus les mots de passe : seule la connexion Outlook marche. */
export const isMicrosoft = (email: string) => /@(outlook|hotmail|live|msn)\./i.test(email);
