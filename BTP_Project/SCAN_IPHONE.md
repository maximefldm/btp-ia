# Scanner une pièce avec un iPhone Pro

## Ce qui marche dans l'app
Plans et 3D > « Scan de pièce » : on dépose un fichier RoomPlan (`.usdz` paramétrique ou `.json`), l'app en tire un plan modifiable avec murs, portes, fenêtres et meubles repérés, puis la 3D. Le fichier est lu sur l'appareil, seules les dimensions partent au serveur. Les murs en biais ou courbes sont ramenés à des pièces rectangulaires et signalés « à vérifier ».

Aujourd'hui, le fichier doit venir d'une app iPhone existante qui exporte au format RoomPlan. Essayé seulement sur des fichiers fabriqués avec la structure d'Apple, pas sur un vrai scan.

## Pourquoi pas directement depuis le site
RoomPlan est réservé aux apps iPhone et iPad : Safari n'y a pas accès, pas plus qu'au capteur LiDAR.

## Ce qu'il faut pour un bouton « Scanner » dans l'app
1. Un iPhone Pro ou un iPad Pro avec LiDAR (iOS 16 ou plus).
2. Un Mac avec Xcode.
3. Un compte Apple Developer payant, à prendre par FLORENCE, pour installer l'app sur d'autres téléphones et la publier.
4. L'app Capacitor (voir OFFLINE_SYNC.md) avec le module ci-dessous.

## Module iPhone (point de départ, jamais compilé ni essayé)
`NSCameraUsageDescription` est obligatoire dans Info.plist.

```swift
import Capacitor
import RoomPlan
import UIKit

@available(iOS 16.0, *)
final class ScanController: UIViewController, RoomCaptureViewDelegate {
    var done: ((Result<String, Error>) -> Void)?
    private var capture: RoomCaptureView!

    override func viewDidLoad() {
        super.viewDidLoad()
        capture = RoomCaptureView(frame: view.bounds)
        capture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        capture.delegate = self
        view.addSubview(capture)
        navigationItem.rightBarButtonItem = UIBarButtonItem(barButtonSystemItem: .done, target: self, action: #selector(stop))
        capture.captureSession.run(configuration: RoomCaptureSession.Configuration())
    }

    @objc private func stop() { capture.captureSession.stop() }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool { true }

    func captureView(didPresent room: CapturedRoom, error: Error?) {
        if let error { done?(.failure(error)); return }
        done?(Result { String(decoding: try JSONEncoder().encode(room), as: UTF8.self) })
    }
}
```

Le module Capacitor ouvre ce contrôleur si `RoomCaptureSession.isSupported`, puis passe le texte JSON à `importScanAction` : `readScan` (src/lib/scan.ts) lit déjà ce format.
