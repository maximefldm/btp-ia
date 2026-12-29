/**
 * Règle le module d'appareil photo (@capgo/camera-preview 9.0.2) sur la meilleure qualité, avant la construction.
 * Le module recompresse les photos de l'iPhone et préfère la vitesse sur Android : sept endroits de son code sont changés.
 * Un passage introuvable arrête tout : une nouvelle version du module doit être relue avant d'être livrée.
 */
import { readFileSync, writeFileSync } from "node:fs";

const base = "node_modules/@capgo/camera-preview/";
const ios = `${base}ios/Sources/CapgoCameraPreviewPlugin/`;
const android = `${base}android/src/main/java/app/capgo/capacitor/camera/preview/`;

const changes = [
  // iPhone : autorise le traitement complet de l'image (Deep Fusion, mode nuit de l'appareil).
  [`${ios}CameraController.swift`,
    "        self.photoOutput?.isHighResolutionCaptureEnabled = true\n\n        // Create video output",
    "        self.photoOutput?.isHighResolutionCaptureEnabled = true\n        self.photoOutput?.maxPhotoQualityPrioritization = .quality\n\n        // Create video output"],
  // iPhone : une photo 4:3 est déjà au bon format, la recadrer la redessinerait pour rien.
  [`${ios}CameraController.swift`,
    "            } else if let aspectRatio = self.requestedAspectRatio {\n                // No max dimensions specified, but",
    "            } else if let aspectRatio = self.requestedAspectRatio, aspectRatio != \"4:3\" {\n                // No max dimensions specified, but"],
  // iPhone : le fichier de l'appareil est gardé tel quel, avec toutes ses informations, quand rien n'est à y dessiner.
  [`${ios}Plugin.swift`,
    "                guard let imageDataWithExif = CaptureImageExifEncoder.createImageData(\n",
    "                let untouched = width == nil && height == nil && !embedTimestamp && !effectiveEmbedLocation && locationForExif == nil\n                    && !(mirrorFrontCamera && capturedFromFrontCamera) && self.cameraController.requestedAspectRatio == \"4:3\"\n                guard let imageDataWithExif = (untouched ? originalPhotoData : nil) ?? CaptureImageExifEncoder.createImageData(\n"],
  // Android : la qualité avant la vitesse, et un JPEG enregistré à 97 au lieu de 85.
  [`${android}CameraXView.java`, "ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY", "ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY"],
  // Android : la hauteur de la barre d'état était comptée deux fois, l'image de la caméra glissait vers le bas.
  [`${android}CameraPreview.java`,
    "        if (isWebViewOffset && y > 0) {\n            y += webViewTopInset;\n        } else if (!isWebViewOffset && lastInclude",
    "        // BTP IA : CameraXView ajoute déjà la hauteur de la barre d'état.\n        if (!isWebViewOffset && lastInclude"],
  // Android : la place se compte dans le cadre commun à la page et à la caméra, déjà placé sous la barre d'état.
  [`${android}CameraXView.java`,
    "                int webViewTopInset = getWebViewTopInset();\n                int webViewLeftInset = getWebViewLeftInset();\n\n                // Handle positioning",
    "                View frame = (View) webView.getParent();\n                int webViewTopInset = webView.getTop() - frame.getPaddingTop();\n                int webViewLeftInset = webView.getLeft() - frame.getPaddingLeft();\n\n                // Handle positioning"],
  [`${android}CaptureResolutionSupport.java`, "DEFAULT_IMAGE_CAPTURE_JPEG_QUALITY = 85;", "DEFAULT_IMAGE_CAPTURE_JPEG_QUALITY = 97;"],
];

for (const [file, from, to] of changes) {
  const code = readFileSync(file, "utf8");
  if (code.includes(to)) continue;
  if (code.split(from).length !== 2) throw new Error(`Module d'appareil photo : passage à changer introuvable dans ${file}`);
  writeFileSync(file, code.replace(from, () => to));
}
console.log("Module d'appareil photo réglé sur la meilleure qualité.");
