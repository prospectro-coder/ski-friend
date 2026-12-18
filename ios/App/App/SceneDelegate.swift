import UIKit
import AVFoundation
import MediaPlayer
import CoreLocation
import Capacitor

/// Native iOS Background CoreLocation Plugin for Ski Friend.
/// Keeps GPS tracking and live friend location streaming running even when the iPhone screen is locked in a jacket pocket.
@objc(BackgroundGpsPlugin)
public class BackgroundGpsPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "BackgroundGpsPlugin"
    public let jsName = "BackgroundGps"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateConfig", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drainBufferedLocations", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enterFriendsHardwareMode", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exitFriendsHardwareMode", returnType: CAPPluginReturnPromise)
    ]

    private let locationManager = CLLocationManager()
    private let stateQueue = DispatchQueue(label: "io.skifriend.bggps.state")

    private var isRunning = false
    private var serverOrigin = "https://skifriend.5-101-113-61.sslip.io"
    private var roomCode = ""
    private var riderId = ""
    private var riderName = "Райдер"
    private var gear = "snowboard"
    private var color = "#38bdf8"
    private var shareEnabled = true
    private var ecoMode = false

    private var lastHttpSentAt: TimeInterval = 0
    private var bufferedLocations: [[String: Any]] = []
    private var savedBrightness: CGFloat? = nil
    private var savedVolume: Float? = nil
    private var volumeView: MPVolumeView? = nil

    public override func load() {
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyBest
        locationManager.distanceFilter = 4
        locationManager.activityType = .fitness
        locationManager.pausesLocationUpdatesAutomatically = false
        DispatchQueue.main.async {
            UIDevice.current.isBatteryMonitoringEnabled = true
            // Bypass iPhone hardware Silent Switch for alarm/alert sirens
            do {
                try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.duckOthers])
                try AVAudioSession.sharedInstance().setActive(true)
            } catch {
                // ignore
            }
            NotificationCenter.default.addObserver(
                self,
                selector: #selector(self.restoreHardwareOnResign),
                name: UIApplication.willResignActiveNotification,
                object: nil
            )
        }
    }

    private func setSystemVolume(_ value: Float) {
        let clamped = max(0.0, min(1.0, value))
        if self.volumeView == nil {
            let vv = MPVolumeView(frame: CGRect(x: -1000, y: -1000, width: 1, height: 1))
            vv.alpha = 0.01
            if let win = UIApplication.shared.connectedScenes
                .compactMap({ $0 as? UIWindowScene })
                .flatMap({ $0.windows })
                .first(where: { $0.isKeyWindow }) {
                win.addSubview(vv)
            }
            self.volumeView = vv
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
            if let slider = self.volumeView?.subviews.first(where: { $0 is UISlider }) as? UISlider {
                slider.value = clamped
            }
        }
    }

    @objc private func restoreHardwareOnResign() {
        restoreFriendsHardware()
    }

    private func restoreFriendsHardware() {
        DispatchQueue.main.async {
            if let b = self.savedBrightness {
                UIScreen.main.brightness = b
                self.savedBrightness = nil
            }
            if let v = self.savedVolume {
                self.setSystemVolume(v)
                self.savedVolume = nil
            }
        }
    }

    @objc func enterFriendsHardwareMode(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.savedBrightness == nil {
                self.savedBrightness = UIScreen.main.brightness
            }
            if self.savedVolume == nil {
                self.savedVolume = AVAudioSession.sharedInstance().outputVolume
            }
            UIScreen.main.brightness = 0.05
            self.setSystemVolume(1.0)
            call.resolve(["ok": true])
        }
    }

    @objc func exitFriendsHardwareMode(_ call: CAPPluginCall) {
        restoreFriendsHardware()
        call.resolve(["ok": true])
    }

    private func applyConfig(from call: CAPPluginCall) {
        stateQueue.sync {
            if let origin = call.getString("serverOrigin"), !origin.isEmpty {
                self.serverOrigin = origin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            }
            self.roomCode = (call.getString("roomCode") ?? "").uppercased()
            self.riderId = call.getString("riderId") ?? self.riderId
            self.riderName = call.getString("riderName") ?? self.riderName
            self.gear = call.getString("gear") ?? self.gear
            self.color = call.getString("color") ?? self.color
            self.shareEnabled = call.getBool("shareEnabled") ?? true
            self.ecoMode = call.getBool("ecoMode") ?? false
        }

        DispatchQueue.main.async {
            self.locationManager.distanceFilter = self.ecoMode ? 10 : 4
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        applyConfig(from: call)

        DispatchQueue.main.async {
            self.isRunning = true
            let status = self.locationManager.authorizationStatus

            if status == .notDetermined {
                self.locationManager.requestAlwaysAuthorization()
            } else if status == .authorizedWhenInUse {
                // Request upgrade to Always so locked-screen background tracking works
                self.locationManager.requestAlwaysAuthorization()
                self.beginUpdates()
            } else if status == .authorizedAlways {
                self.beginUpdates()
            } else {
                self.notifyListeners("error", data: [
                    "code": "DENIED",
                    "message": "Нет доступа к геолокации. Открой Настройки iPhone → Ski Friend → Геопозиция → Всегда + Точная геопозиция."
                ])
            }

            call.resolve(["authorized": self.statusString(status)])
        }
    }

    @objc func updateConfig(_ call: CAPPluginCall) {
        applyConfig(from: call)
        call.resolve()
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.isRunning = false
            self.locationManager.stopUpdatingLocation()
            self.locationManager.allowsBackgroundLocationUpdates = false
            call.resolve()
        }
    }

    @objc func drainBufferedLocations(_ call: CAPPluginCall) {
        var items: [[String: Any]] = []
        stateQueue.sync {
            items = self.bufferedLocations
            self.bufferedLocations.removeAll()
        }
        call.resolve(["locations": items])
    }

    private func beginUpdates() {
        locationManager.allowsBackgroundLocationUpdates = true
        locationManager.pausesLocationUpdatesAutomatically = false
        if #available(iOS 11.0, *) {
            locationManager.showsBackgroundLocationIndicator = true
        }
        locationManager.startUpdatingLocation()
    }

    private func statusString(_ s: CLAuthorizationStatus) -> String {
        switch s {
        case .authorizedAlways: return "always"
        case .authorizedWhenInUse: return "whenInUse"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "notDetermined"
        @unknown default: return "unknown"
        }
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        if isRunning && (status == .authorizedAlways || status == .authorizedWhenInUse) {
            beginUpdates()
        } else if isRunning && (status == .denied || status == .restricted) {
            notifyListeners("error", data: [
                "code": "DENIED",
                "message": "Разреши геолокацию «Всегда» и «Точная геопозиция» в Настройках iPhone → Ski Friend."
            ])
        }
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        notifyListeners("error", data: [
            "code": "LOCATION_ERROR",
            "message": error.localizedDescription
        ])
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let loc = locations.last else { return }
        if loc.horizontalAccuracy < 0 || loc.horizontalAccuracy > 85 { return }

        let speedMs: Any = loc.speed >= 0 ? loc.speed : NSNull()
        let altitude: Any = loc.verticalAccuracy >= 0 ? loc.altitude : NSNull()
        let heading: Any = loc.course >= 0 ? loc.course : NSNull()
        let tsMs = Int64(loc.timestamp.timeIntervalSince1970 * 1000)

        let payload: [String: Any] = [
            "lat": loc.coordinate.latitude,
            "lng": loc.coordinate.longitude,
            "altitude": altitude,
            "speedMs": speedMs,
            "accuracy": loc.horizontalAccuracy,
            "heading": heading,
            "timestamp": tsMs
        ]

        let appState = UIApplication.shared.applicationState
        if appState == .background {
            stateQueue.sync {
                if self.bufferedLocations.count < 12000 {
                    self.bufferedLocations.append(payload)
                }
            }
            sendBackgroundTelemetry(loc: loc)
        } else {
            notifyListeners("location", data: payload)
        }
    }

    /// Direct native URLSession relay while iPhone screen is locked so friends keep seeing live position on the slope.
    private func sendBackgroundTelemetry(loc: CLLocation) {
        var cfg: (origin: String, room: String, id: String, name: String, gear: String, color: String, share: Bool, eco: Bool) =
            ("", "", "", "", "snowboard", "#38bdf8", false, false)
        var shouldSend = false
        let now = Date().timeIntervalSince1970

        stateQueue.sync {
            let minGap: TimeInterval = self.ecoMode ? 5.0 : 2.0
            if self.shareEnabled && !self.roomCode.isEmpty && !self.riderId.isEmpty && (now - self.lastHttpSentAt >= minGap) {
                self.lastHttpSentAt = now
                shouldSend = true
                cfg = (self.serverOrigin, self.roomCode, self.riderId, self.riderName, self.gear, self.color, self.shareEnabled, self.ecoMode)
            }
        }
        guard shouldSend else { return }

        guard let encodedRoom = cfg.room.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
              let url = URL(string: "\(cfg.origin)/api/rooms/\(encodedRoom)/telemetry") else { return }

        let speedKmh = loc.speed >= 0 ? max(0, min(180, loc.speed * 3.6)) : 0
        var batteryVal: Any = NSNull()
        let rawBat = UIDevice.current.batteryLevel
        if rawBat >= 0 {
            batteryVal = Int(round(rawBat * 100))
        }

        let bodyObj: [String: Any] = [
            "rider": [
                "id": cfg.id,
                "name": cfg.name,
                "gear": cfg.gear,
                "color": cfg.color,
                "lat": loc.coordinate.latitude,
                "lng": loc.coordinate.longitude,
                "altitude": loc.verticalAccuracy >= 0 ? round(loc.altitude * 10) / 10 : NSNull(),
                "speedKmh": round(speedKmh * 10) / 10,
                "heading": loc.course >= 0 ? round(loc.course) : 0,
                "accuracy": round(loc.horizontalAccuracy * 10) / 10,
                "state": speedKmh > 5 ? "downhill" : "stopped",
                "battery": batteryVal
            ]
        ]

        guard let jsonData = try? JSONSerialization.data(withJSONObject: bodyObj) else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 8
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = jsonData

        URLSession.shared.dataTask(with: req).resume()
    }
}

class SkiFriendViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(BackgroundGpsPlugin())
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = SkiFriendViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
