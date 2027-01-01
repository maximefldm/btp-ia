// Essais seulement : note chaque demande de page reçue par le serveur, pour savoir si un appui dans l'application est arrivé jusqu'à lui.
import http from "node:http";
import fs from "node:fs";
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, ...rest) {
  if (event === "request" && !/^\/(_next|icon|.*\.(png|jpg|webp|svg|js)$)/.test(req.url)) fs.appendFile("acces.log", `${new Date().toISOString().slice(11, 23)} ${req.method} ${req.url.slice(0, 120)} ${req.headers.rsc ? "rsc" : ""} ${req.headers["next-router-prefetch"] ? "avance" : ""}\n`, () => {});
  return emit.call(this, event, req, ...rest);
};
