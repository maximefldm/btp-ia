import AVFoundation
import Capacitor
import UIKit
#if !targetEnvironment(simulator)
import RoomPlan
#endif

/// Scan mesuré d'une pièce avec RoomPlan, sur les iPhone Pro et iPad Pro qui ont un capteur LiDAR.
/// Rend le JSON d'Apple (dimensions et positions, aucune image) : src/lib/scan.ts en fait un plan.
@objc(RoomScanPlugin)
final class RoomScanPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RoomScanPlugin"
    let jsName = "RoomScan"
    let pluginMethods: [CAPPluginMethod] = ["supported", "scan"]
        .map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    @objc func supported(_ call: CAPPluginCall) {
        #if targetEnvironment(simulator)
        call.resolve(["supported": false])
        #else
        DispatchQueue.main.async { call.resolve(["supported": RoomCaptureSession.isSupported]) }
        #endif
    }

    /// Vide si la personne ferme sans terminer.
    @objc func scan(_ call: CAPPluginCall) {
        #if targetEnvironment(simulator)
        call.reject("Scan indisponible", "unsupported")
        #else
        AVCaptureDevice.requestAccess(for: .video) { allowed in
            DispatchQueue.main.async {
                guard RoomCaptureSession.isSupported else { return call.reject("Scan indisponible", "unsupported") }
                guard allowed else { return call.reject("Appareil photo refusé", "refused") }
                guard let page = self.bridge?.viewController, page.presentedViewController == nil else { return call.reject("Scan déjà ouvert", "busy") }
                let screen = RoomScanController()
                screen.done = { result in
                    page.dismiss(animated: true) {
                        switch result {
                        case .success(let json): call.resolve(json.map { ["scan": $0] } ?? [:])
                        case .failure(let error): call.reject(error.localizedDescription, "failed", error)
                        }
                    }
                }
                let frame = UINavigationController(rootViewController: screen)
                frame.modalPresentationStyle = .fullScreen
                page.present(frame, animated: true)
            }
        }
        #endif
    }
}

#if !targetEnvironment(simulator)
final class RoomScanController: UIViewController, RoomCaptureViewDelegate {
    var done: ((Result<String?, Error>) -> Void)?
    private var capture: RoomCaptureView!
    private var result: Result<String?, Error>?

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Faites le tour de la pièce"
        capture = RoomCaptureView(frame: view.bounds)
        capture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        capture.delegate = self
        view.addSubview(capture)
        navigationItem.leftBarButtonItem = UIBarButtonItem(title: "Annuler", style: .plain, target: self, action: #selector(cancel))
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Terminer", style: .done, target: self, action: #selector(stop))
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true
        capture.captureSession.run(configuration: RoomCaptureSession.Configuration())
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
    }

    @objc private func cancel() {
        capture.delegate = nil
        capture.captureSession.stop()
        finish(.success(nil))
    }

    /// Arrête la caméra : RoomPlan calcule, puis montre la pièce en volume avant de la garder.
    @objc private func stop() {
        navigationItem.rightBarButtonItem?.isEnabled = false
        title = "Calcul de la pièce…"
        capture.captureSession.stop()
    }

    @objc private func keep() {
        if let result { finish(result) }
    }

    private func finish(_ result: Result<String?, Error>) {
        done?(result)
        done = nil
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool { true }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        if let error, processedResult.walls.isEmpty { return finish(.failure(error)) }
        result = Result { String(decoding: try JSONEncoder().encode(processedResult), as: UTF8.self) }
        title = "Pièce scannée"
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Garder", style: .done, target: self, action: #selector(keep))
    }
}
#endif
