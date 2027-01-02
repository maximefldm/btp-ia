/** Page de l'application affichée dans la conversation avec l'assistant (components/assistant-views.tsx) : sans menu, sans second assistant. */
export const EMBED = "btp-embed";
export const embedded = () => typeof window !== "undefined" && window.name === EMBED && window !== window.top;
/** Fenêtre qui porte l'assistant : celle du dessus quand la page est affichée dans une conversation. */
export const host = (): Window => (embedded() ? window.top! : window);
