import AVFoundation
import CallKit
import Capacitor
import PushKit
import UIKit

/// Sonnerie d'un appel de collègue avec l'écran d'appel de l'iPhone, application fermée et téléphone verrouillé compris.
///
/// Répondre ouvre l'application (Face ID si le téléphone est verrouillé) et la conversation se fait dans la page.
/// L'écran d'appel d'Apple s'efface alors : il garderait le micro pour lui et la page serait muette
/// (réponse d'un ingénieur d'Apple : developer.apple.com/forums/thread/767949).
final class Ringer: NSObject {
    static let shared = Ringer()

    struct Call {
        let uuid: UUID
        /// Identifiant du serveur, en minuscules.
        let id: String
        let name: String
        let key: String
    }

    private static let on = "appels-actifs"
    /// Durée de la sonnerie, comme RING_SECONDS dans src/lib/calls.ts.
    private static let ringSeconds: TimeInterval = 40
    private let device = UUID().uuidString.lowercased()
    private var registry: PKPushRegistry?
    private var waiting: [(String?) -> Void] = []
    private var call: Call?
    private var answered = false
    private var handedOver = false
    private var watch: Timer?
    private var since = Date()
    weak var plugin: CallsPlugin?

    private lazy var provider: CXProvider = {
        let c = CXProviderConfiguration()
        c.supportsVideo = true
        c.maximumCallGroups = 1
        c.maximumCallsPerCallGroup = 1
        c.supportedHandleTypes = [.generic]
        // Les appels sont dans la page Appels de l'application, visible des deux personnes seulement.
        c.includesCallsInRecents = false
        let p = CXProvider(configuration: c)
        p.setDelegate(self, queue: .main)
        return p
    }()

    // MARK: Inscription

    /// À chaque lancement : sans cela, un appel reçu application fermée serait perdu et iOS couperait la sonnerie.
    func resume() {
        if UserDefaults.standard.bool(forKey: Self.on) { listen() }
        NotificationCenter.default.addObserver(self, selector: #selector(opened), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    private func listen() {
        guard registry == nil else { return }
        let r = PKPushRegistry(queue: .main)
        r.delegate = self
        r.desiredPushTypes = [.voIP]
        registry = r
    }

    func register(_ done: @escaping (String?) -> Void) {
        UserDefaults.standard.set(true, forKey: Self.on)
        listen()
        if let token = registry?.pushToken(for: .voIP) { return done(Self.hex(token)) }
        waiting.append(done)
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in self?.reply(nil) }
    }

    func forget() {
        UserDefaults.standard.set(false, forKey: Self.on)
        registry?.desiredPushTypes = []
        registry = nil
        if let c = call { close(c.id, .remoteEnded) }
    }

    private func reply(_ token: String?) {
        let list = waiting
        waiting = []
        list.forEach { $0(token) }
    }

    private static func hex(_ d: Data) -> String { d.map { String(format: "%02x", $0) }.joined() }

    // MARK: Sonnerie

    private func ring(_ payload: [AnyHashable: Any], must: Bool, done: @escaping () -> Void) {
        let id = (payload["id"] as? String ?? "").lowercased()
        // Application ouverte et iOS récent : la page sonne elle-même.
        if !must { return done() }
        let uuid = UUID(uuidString: id) ?? UUID()
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: "BTP IA")
        update.localizedCallerName = payload["name"] as? String ?? "BTP IA"
        // Annoncé comme un appel vidéo, sinon iOS n'ouvre pas l'application quand on décroche téléphone verrouillé.
        update.hasVideo = true
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        let fresh = call == nil && UUID(uuidString: id) != nil
        if fresh {
            call = Call(uuid: uuid, id: id, name: update.localizedCallerName ?? "", key: payload["key"] as? String ?? "")
            answered = false
            handedOver = false
            since = Date()
        }
        provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
            defer { done() }
            guard let self else { return }
            // Refusé par iOS (Ne pas déranger, contact bloqué) : l'appel devient un appel manqué.
            if error != nil {
                if fresh { self.clear() }
            } else if !fresh {
                // Apple exige d'afficher chaque appel reçu ; celui-ci ne peut pas être pris.
                self.provider.reportCall(with: uuid, endedAt: nil, reason: .failed)
            } else {
                self.plugin?.notifyListeners("ringing", data: ["id": id], retainUntilConsumed: true)
                self.follow()
            }
        }
    }

    /// Tant que ça sonne : l'appelant a-t-il renoncé, a-t-on répondu ailleurs ?
    private func follow() {
        watch?.invalidate()
        watch = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            guard let self, let c = self.call else { return }
            if Date().timeIntervalSince(self.since) > Self.ringSeconds { return self.close(c.id, .unanswered) }
            self.ask(c, "GET") { status in
                switch status {
                case "elsewhere", "active": self.close(c.id, .answeredElsewhere)
                case "declined": self.close(c.id, .declinedElsewhere)
                case "missed", "ended": self.close(c.id, .remoteEnded)
                default: break
                }
            }
        }
    }

    /// L'appel ne sonne plus, ou la page l'a pris.
    func close(_ id: String, _ reason: CXCallEndedReason) {
        guard let c = call, c.id == id.lowercased(), !handedOver else { return }
        provider.reportCall(with: c.uuid, endedAt: nil, reason: reason)
        clear()
    }

    private func clear() {
        watch?.invalidate()
        watch = nil
        call = nil
        answered = false
        handedOver = false
    }

    // MARK: Passage à la page

    @objc private func opened() { handOver() }

    /// Décroché et application à l'écran : l'écran d'appel d'Apple rend le micro, puis la page prend l'appel.
    private func handOver() {
        guard let c = call, answered, !handedOver, UIApplication.shared.applicationState == .active else { return }
        handedOver = true
        watch?.invalidate()
        provider.reportCall(with: c.uuid, endedAt: nil, reason: .remoteEnded)
        // iOS prévient quand il a rendu le micro (didDeactivate) ; sinon on n'attend pas plus d'une seconde.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.give(c) }
    }

    private func give(_ c: Call) {
        guard call?.uuid == c.uuid, handedOver else { return }
        clear()
        plugin?.notifyListeners("answered", data: ["id": c.id, "name": c.name, "locked": false], retainUntilConsumed: true)
        if plugin == nil { late = c }
    }

    /// Appel décroché avant que la page n'existe.
    private var late: Call?
    func attach(_ p: CallsPlugin) {
        plugin = p
        if let c = late {
            late = nil
            p.notifyListeners("answered", data: ["id": c.id, "name": c.name, "locked": false], retainUntilConsumed: true)
        } else if let c = call, !answered {
            p.notifyListeners("ringing", data: ["id": c.id], retainUntilConsumed: true)
        }
    }

    // MARK: Serveur

    private static let server: URL? = {
        guard let file = Bundle.main.url(forResource: "capacitor.config", withExtension: "json"),
              let data = try? Data(contentsOf: file),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let url = (json["server"] as? [String: Any])?["url"] as? String else { return nil }
        return URL(string: url)
    }()

    /// La clé reçue avec l'appel permet seulement de savoir s'il sonne encore et de le refuser.
    private func ask(_ c: Call, _ method: String, then: @escaping (String?) -> Void = { _ in }) {
        guard let base = Self.server, var parts = URLComponents(url: base.appendingPathComponent("api/calls/\(c.id)"), resolvingAgainstBaseURL: false) else { return }
        if method == "GET" { parts.queryItems = [URLQueryItem(name: "device", value: device)] }
        guard let url = parts.url else { return }
        var r = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
        r.httpMethod = method
        r.setValue("Bearer \(c.key)", forHTTPHeaderField: "Authorization")
        if method == "POST" {
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
            r.httpBody = try? JSONSerialization.data(withJSONObject: ["action": "end", "device": device])
        }
        let work = UIApplication.shared.beginBackgroundTask()
        URLSession.shared.dataTask(with: r) { data, _, _ in
            let status = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["status"] as? String
            DispatchQueue.main.async {
                then(status)
                UIApplication.shared.endBackgroundTask(work)
            }
        }.resume()
    }
}

extension Ringer: PKPushRegistryDelegate {
    func pushRegistry(_ registry: PKPushRegistry, didUpdate credentials: PKPushCredentials, for type: PKPushType) {
        reply(Self.hex(credentials.token))
    }

    func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {}

    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for type: PKPushType, completion: @escaping () -> Void) {
        ring(payload.dictionaryPayload, must: true, done: completion)
    }

    @available(iOS 26.4, *)
    func pushRegistry(_ registry: PKPushRegistry, didReceiveIncomingVoIPPushWith payload: PKPushPayload, metadata: PKVoIPPushMetadata, withCompletionHandler completion: @escaping () -> Void) {
        ring(payload.dictionaryPayload, must: metadata.mustReport, done: completion)
    }
}

extension Ringer: CXProviderDelegate {
    func providerDidReset(_ provider: CXProvider) { clear() }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        guard let c = call, c.uuid == action.callUUID else { return action.fail() }
        answered = true
        action.fulfill()
        handOver()
        // Téléphone jamais déverrouillé : l'appel n'est pas pris, l'appelant entend « pas de réponse ».
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.ringSeconds) { [weak self] in
            if self?.call?.uuid == c.uuid { self?.close(c.id, .unanswered) }
        }
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        if let c = call, c.uuid == action.callUUID, !handedOver {
            ask(c, "POST")
            clear()
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        if let c = call, handedOver { give(c) }
    }
}

/// Pont entre la page (src/lib/native-calls.ts) et la sonnerie de l'iPhone.
@objc(CallsPlugin)
final class CallsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CallsPlugin"
    let jsName = "Calls"
    let pluginMethods: [CAPPluginMethod] = ["register", "forget", "done", "talking", "state", "allowMic", "allowScreen"]
        .map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    override func load() {
        DispatchQueue.main.async { Ringer.shared.attach(self) }
    }

    @objc func register(_ call: CAPPluginCall) {
        DispatchQueue.main.async { Ringer.shared.register { token in call.resolve(token.map { ["token": $0] } ?? [:]) } }
    }

    @objc func forget(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            Ringer.shared.forget()
            call.resolve()
        }
    }

    @objc func done(_ call: CAPPluginCall) {
        let id = call.getString("id") ?? ""
        DispatchQueue.main.async {
            Ringer.shared.close(id, .remoteEnded)
            call.resolve()
        }
    }

    /// Sur iPhone, le mode d'arrière-plan « audio » suffit à garder la conversation.
    @objc func talking(_ call: CAPPluginCall) { call.resolve() }

    @objc func state(_ call: CAPPluginCall) {
        let mic: String
        switch AVAudioSession.sharedInstance().recordPermission {
        case .granted: mic = "granted"
        case .denied: mic = "denied"
        default: mic = "prompt"
        }
        call.resolve(["mic": mic, "screen": true])
    }

    @objc func allowMic(_ call: CAPPluginCall) {
        AVAudioSession.sharedInstance().requestRecordPermission { _ in self.state(call) }
    }

    @objc func allowScreen(_ call: CAPPluginCall) { call.resolve() }
}
