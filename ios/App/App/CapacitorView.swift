import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        BridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

/// Ajoute au pont les modules qui font partie de l'application : appels (Calls.swift) et scan de pièce (RoomScan.swift).
final class BridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(CallsPlugin())
        bridge?.registerPluginInstance(RoomScanPlugin())
    }
}
