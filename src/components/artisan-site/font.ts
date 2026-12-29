import localFont from "next/font/local";
/** Police des sites d'artisans, à largeur variable, servie par l'application. */
export const siteFont = localFont({ src: "../../../node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2", variable: "--font-as", weight: "100 900", declarations: [{ prop: "font-stretch", value: "62% 125%" }], display: "swap" });
