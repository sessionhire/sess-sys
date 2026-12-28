import UIKit
import AVFoundation
import Capacitor
// The simulator has no camera and no lidar, and not all of these.
#if !targetEnvironment(simulator)
import ARKit
import RealityKit
import RoomPlan
#endif

/// A venue scanned with the phone's own lidar (ADR 0337), two ways. "rooms" is Apple's RoomPlan: walls, doors, windows and
/// furniture found and measured, one room after another, put together as one building. "shape" is the surface of whatever
/// the lidar sees, for stages, balconies and halls that aren't a room. The page asks which this phone can do with `ways()`,
/// opens one with `scan({ way })`, and reads what it made a part at a time with `read({ at, length })`, since a hall is too
/// much for one answer; `done()` lets it go. What it makes of it is the page's (web/src/jobs/phoneScan.ts): this only says
/// what the phone saw, in metres, y up. Nothing leaves the phone from here.
@objc(VenueScanPlugin)
class VenueScanPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "VenueScanPlugin"
    let jsName = "VenueScan"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "ways", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "done", returnType: CAPPluginReturnPromise)
    ]
    /// The last scan, until the page has it. Only touched on the main thread.
    private var made: Data?

    @objc func ways(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            var rooms = false
            var several = false
            var shape = false
            #if !targetEnvironment(simulator)
            if #available(iOS 16.0, *) { rooms = RoomCaptureSession.isSupported }
            if #available(iOS 17.0, *) { several = rooms }
            shape = ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh)
            #endif
            call.resolve(["rooms": rooms, "several": several, "shape": shape])
        }
    }

    @objc func scan(_ call: CAPPluginCall) {
        let way = call.getString("way") ?? ""
        AVCaptureDevice.requestAccess(for: .video) { allowed in
            DispatchQueue.main.async {
                guard allowed else {
                    call.reject("No camera", "camera")
                    return
                }
                #if targetEnvironment(simulator)
                call.reject("No lidar", "unsupported")
                #else
                guard let screen = self.bridge?.viewController, screen.presentedViewController == nil else {
                    call.reject("No screen to show it on", "busy")
                    return
                }
                let done: (Data?, Int) -> Void = { data, rooms in
                    self.made = data
                    screen.dismiss(animated: true) {
                        if let data = data {
                            call.resolve(["way": way, "bytes": data.count, "rooms": rooms])
                        } else {
                            call.resolve(["cancelled": true])
                        }
                    }
                }
                let scanner: UIViewController
                if way == "rooms", #available(iOS 16.0, *), RoomCaptureSession.isSupported {
                    scanner = VenueRoomsScreen(done: done)
                } else if way == "shape", ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) {
                    scanner = VenueShapeScreen(done: done)
                } else {
                    call.reject("This phone can't", "unsupported")
                    return
                }
                scanner.modalPresentationStyle = .fullScreen
                screen.present(scanner, animated: true)
                #endif
            }
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        let at = call.getInt("at") ?? 0
        let length = call.getInt("length") ?? 0
        DispatchQueue.main.async {
            guard let made = self.made, at >= 0, length > 0, at < made.count else {
                call.reject("Nothing there")
                return
            }
            let from = made.startIndex + at
            let part = made.subdata(in: from..<min(from + length, made.endIndex))
            call.resolve(["data": part.base64EncodedString()])
        }
    }

    @objc func done(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.made = nil
            call.resolve()
        }
    }
}

#if !targetEnvironment(simulator)

/// What both scanners share: the camera's picture edge to edge, Cancel at the top, what to do in a line, and the one next
/// thing at the foot. The screen is kept on, since a scan is minutes of walking with no touch.
class VenueScanScreen: UIViewController {
    fileprivate let done: (Data?, Int) -> Void
    fileprivate let said = UILabel()
    // Not "next": every view controller has one already.
    fileprivate let onward = UIButton(type: .system)
    fileprivate let other = UIButton(type: .system)
    private let cancel = UIButton(type: .system)
    private var over = false

    init(done: @escaping (Data?, Int) -> Void) {
        self.done = done
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("Made in code") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        overrideUserInterfaceStyle = .dark
        said.numberOfLines = 0
        said.textAlignment = .center
        said.font = .preferredFont(forTextStyle: .body)
        said.adjustsFontForContentSizeCategory = true
        said.textColor = .white
        dress(onward, filled: true)
        dress(other, filled: false)
        dress(cancel, filled: false)
        cancel.setTitle("Cancel", for: .normal)
        cancel.addTarget(self, action: #selector(leave), for: .touchUpInside)
        other.isHidden = true

        let foot = UIStackView(arrangedSubviews: [said, onward, other])
        foot.axis = .vertical
        foot.spacing = 12
        foot.isLayoutMarginsRelativeArrangement = true
        foot.layoutMargins = UIEdgeInsets(top: 16, left: 16, bottom: 16, right: 16)
        foot.backgroundColor = UIColor.black.withAlphaComponent(0.72)
        foot.layer.cornerRadius = 16
        for v in [foot, cancel] as [UIView] {
            v.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(v)
        }
        let safe = view.safeAreaLayoutGuide
        let wide = foot.widthAnchor.constraint(equalTo: safe.widthAnchor, constant: -32)
        wide.priority = .defaultHigh
        NSLayoutConstraint.activate([
            foot.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -8),
            foot.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            foot.widthAnchor.constraint(lessThanOrEqualToConstant: 480),
            wide,
            cancel.topAnchor.constraint(equalTo: safe.topAnchor, constant: 8),
            cancel.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16)
        ])
    }

    /// The camera's view, under the controls.
    fileprivate func show(_ camera: UIView) {
        camera.frame = view.bounds
        camera.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.insertSubview(camera, at: 0)
    }

    private func dress(_ button: UIButton, filled: Bool) {
        var look = filled ? UIButton.Configuration.filled() : UIButton.Configuration.gray()
        look.cornerStyle = .large
        look.contentInsets = NSDirectionalEdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16)
        button.configuration = look
        button.heightAnchor.constraint(greaterThanOrEqualToConstant: 48).isActive = true
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        UIApplication.shared.isIdleTimerDisabled = true
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        UIApplication.shared.isIdleTimerDisabled = false
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    /// What's lost by leaving now, or nothing if there's nothing yet.
    fileprivate var lost: String? { nil }
    /// The camera stopped.
    fileprivate func stop() {}

    @objc private func leave() {
        guard let lost = lost else {
            finish(nil, 0)
            return
        }
        let ask = UIAlertController(title: "Throw this scan away?", message: lost, preferredStyle: .alert)
        ask.addAction(UIAlertAction(title: "Keep scanning", style: .cancel))
        ask.addAction(UIAlertAction(title: "Throw it away", style: .destructive) { _ in self.finish(nil, 0) })
        present(ask, animated: true)
    }

    fileprivate func finish(_ data: Data?, _ rooms: Int) {
        guard !over else { return }
        over = true
        stop()
        done(data, rooms)
    }
}

/// Rooms, by Apple's RoomPlan, whose own view shows what it has found and coaches the person round. Each finished room is
/// kept, and from iOS 17 the next is scanned in the same go, so they come out joined as the building is.
@available(iOS 16.0, *)
@objc(VenueRoomsScreen)
class VenueRoomsScreen: VenueScanScreen, RoomCaptureViewDelegate, RoomCaptureSessionDelegate {
    private var capture: RoomCaptureView?
    private var rooms: [CapturedRoom] = []
    private var started = false
    private enum Step { case scanning, reading, shown, joining }
    private var step = Step.scanning { didSet { say() } }

    override func viewDidLoad() {
        super.viewDidLoad()
        let capture = RoomCaptureView(frame: view.bounds)
        capture.captureSession.delegate = self
        capture.delegate = self
        self.capture = capture
        show(capture)
        onward.addTarget(self, action: #selector(goOn), for: .touchUpInside)
        other.addTarget(self, action: #selector(another), for: .touchUpInside)
        say()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        begin()
    }

    private func begin() {
        capture?.captureSession.run(configuration: RoomCaptureSession.Configuration())
        step = .scanning
    }

    override fileprivate var lost: String? {
        switch rooms.count {
        case 0: return nil
        case 1: return "The room you've scanned will be gone."
        default: return "The \(rooms.count) rooms you've scanned will be gone."
        }
    }

    override fileprivate func stop() {
        capture?.captureSession.stop()
        capture?.captureSession.arSession.pause()
    }

    private func say() {
        let n = rooms.count
        onward.isEnabled = step == .scanning || step == .shown
        other.isHidden = true
        switch step {
        case .scanning:
            said.text = n == 0 ? "Walk round the room, pointing at where the walls meet the floor and the ceiling." : "Room \(n + 1). Walk round it the same way."
            onward.setTitle("Finish this room", for: .normal)
        case .reading:
            said.text = "Making the room…"
            onward.setTitle("Finish this room", for: .normal)
        case .shown:
            said.text = n == 0 ? "No walls were found. Try again, more slowly, with the lights on." : n == 1 ? "1 room scanned." : "\(n) rooms scanned."
            onward.setTitle(n == 0 ? "Try again" : n == 1 ? "Use this scan" : "Use these \(n) rooms", for: .normal)
            if n > 0, #available(iOS 17.0, *) {
                other.isHidden = false
                other.setTitle("Scan the next room", for: .normal)
            }
        case .joining:
            said.text = "Putting it together…"
        }
    }

    @objc private func goOn() {
        switch step {
        case .scanning:
            step = .reading
            // Kept running between rooms, or the next one wouldn't know where it is beside this one.
            if #available(iOS 17.0, *) {
                capture?.captureSession.stop(pauseARSession: false)
            } else {
                capture?.captureSession.stop()
            }
        case .shown:
            if rooms.isEmpty { begin() } else { join() }
        case .reading, .joining:
            break
        }
    }

    @objc private func another() {
        said.text = "Walk to the next room with the phone still held up, so it knows the way."
        begin()
    }

    func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool { true }

    func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
        DispatchQueue.main.async {
            // One that ended early, too hot or too large, still has what it had seen.
            if !processedResult.walls.isEmpty { self.rooms.append(processedResult) }
            self.step = .shown
        }
    }

    private func join() {
        step = .joining
        let rooms = self.rooms
        Task { @MainActor in
            var said: [String: Any] = ["format": "sessionhire/rooms", "version": 1, "rooms": rooms.count]
            var joined = false
            if #available(iOS 17.0, *), rooms.count > 1 {
                if let whole = try? await StructureBuilder(options: [.beautifyObjects]).capturedStructure(from: rooms) {
                    joined = true
                    said["surfaces"] = [whole.walls, whole.floors, whole.doors, whole.windows, whole.openings].flatMap { $0.map(Self.told) }
                    said["objects"] = whole.objects.map(Self.toldObject)
                }
            }
            if !joined {
                // As each was scanned: still where they stand beside each other, with a wall between two of them there twice.
                var surfaces: [[String: Any]] = []
                for r in rooms {
                    var all = [r.walls, r.doors, r.windows, r.openings]
                    if #available(iOS 17.0, *) { all.append(r.floors) }
                    surfaces += all.flatMap { $0.map(Self.told) }
                }
                said["surfaces"] = surfaces
                said["objects"] = rooms.flatMap { $0.objects.map(Self.toldObject) }
            }
            self.finish(try? JSONSerialization.data(withJSONObject: said), rooms.count)
        }
    }

    /// A number as JSON can hold it.
    private static func n(_ v: Float) -> Double { v.isFinite ? (Double(v) * 10_000).rounded() / 10_000 : 0 }

    private static func place(_ m: simd_float4x4) -> [Double] {
        [m.columns.0, m.columns.1, m.columns.2, m.columns.3].flatMap { [n($0.x), n($0.y), n($0.z), n($0.w)] }
    }

    private static func told(_ s: CapturedRoom.Surface) -> [String: Any] {
        var t: [String: Any] = ["size": [n(s.dimensions.x), n(s.dimensions.y), n(s.dimensions.z)], "at": place(s.transform)]
        switch s.category {
        case .wall: t["is"] = "wall"
        case .door: t["is"] = "door"
        case .window: t["is"] = "window"
        case .opening: t["is"] = "opening"
        case .floor: t["is"] = "floor"
        @unknown default: t["is"] = "other"
        }
        // Where a curved wall is centred is only told from iOS 17; before it, the wall is drawn straight.
        if #available(iOS 17.0, *), let c = s.curve {
            t["curve"] = [
                "x": n(c.center.x), "z": n(c.center.y), "radius": n(c.radius),
                "from": n(Float(c.startAngle.converted(to: .radians).value)), "to": n(Float(c.endAngle.converted(to: .radians).value))
            ]
        }
        if #available(iOS 17.0, *) {
            t["story"] = s.story
            if !s.polygonCorners.isEmpty { t["corners"] = s.polygonCorners.map { [n($0.x), n($0.y)] } }
        }
        return t
    }

    private static func toldObject(_ o: CapturedRoom.Object) -> [String: Any] {
        var t: [String: Any] = ["is": String(describing: o.category), "size": [n(o.dimensions.x), n(o.dimensions.y), n(o.dimensions.z)], "at": place(o.transform)]
        if #available(iOS 17.0, *) { t["story"] = o.story }
        return t
    }
}

/// The surface of whatever the lidar has seen (ARKit's scene reconstruction), coloured over the camera's picture as it's
/// caught, so a gap is seen while there's still time to fill it.
///
/// The phone only holds the surface near where it stands, and lets go of the rest as the person walks on. So each part is
/// copied out as it comes, and what's saved is those copies: a place bigger than the phone's own reach is whole at the end.
class VenueShapeScreen: VenueScanScreen, ARSessionDelegate {
    private let camera = ARView(frame: .zero, cameraMode: .ar, automaticallyConfigureSession: false)
    private static let walk = "Walk slowly, within 5 m of what matters. What's coloured over is caught."
    /// Past this the lidar sees nothing, so news of a part this far off isn't from looking at it.
    private static let reach: Float = 6

    /// One part of the surface as the phone last gave it.
    private struct Part {
        /// Its corners, measured from `at`.
        var points: [SIMD3<Float>]
        /// Each triangle's three corners.
        var corners: [UInt32]
        /// What each triangle is (ARKit's own numbers, 0 for not known), filled up to a multiple of four.
        var kinds: [UInt8]
        /// Where it stands.
        var at: simd_float4x4
    }
    /// Every part caught so far, by the phone's name for it. Only touched on the main thread.
    private var kept: [UUID: Part] = [:]
    /// The parts the phone has let go of, which it no longer colours, so this does.
    private var drawn: [UUID: AnchorEntity] = [:]
    private static let caught: UnlitMaterial = {
        var look = UnlitMaterial(color: .systemTeal)
        look.blending = .transparent(opacity: 0.4)
        return look
    }()

    override func viewDidLoad() {
        super.viewDidLoad()
        camera.debugOptions.insert(.showSceneUnderstanding)
        camera.session.delegate = self
        show(camera)
        said.text = Self.walk
        onward.setTitle("Finish", for: .normal)
        onward.addTarget(self, action: #selector(finished), for: .touchUpInside)
        let how = ARWorldTrackingConfiguration()
        // Named parts (walls, floor, seats) where the phone can tell, which become layers.
        how.sceneReconstruction = ARWorldTrackingConfiguration.supportsSceneReconstruction(.meshWithClassification) ? .meshWithClassification : .mesh
        how.planeDetection = [.horizontal, .vertical]
        how.environmentTexturing = .none
        camera.session.run(how)
    }

    override fileprivate var lost: String? { kept.isEmpty ? nil : "What you've scanned will be gone." }

    override fileprivate func stop() { camera.session.pause() }

    func session(_ session: ARSession, cameraDidChangeTrackingState state: ARCamera) {
        let words: String
        switch state.trackingState {
        case .limited(.excessiveMotion): words = "Slower: it's losing its place."
        case .limited(.insufficientFeatures): words = "Point at something with more on it: it's losing its place."
        case .limited(.relocalizing): words = "Go back to where you just were, so it finds its place again."
        case .notAvailable, .limited: words = "Hold still a moment…"
        case .normal: words = Self.walk
        }
        DispatchQueue.main.async { if self.onward.isEnabled { self.said.text = words } }
    }

    func session(_ session: ARSession, didAdd anchors: [ARAnchor]) { keep(anchors, from: session) }

    func session(_ session: ARSession, didUpdate anchors: [ARAnchor]) { keep(anchors, from: session) }

    func session(_ session: ARSession, didRemove anchors: [ARAnchor]) {
        // Let go of by the phone, not by us.
        for case let anchor as ARMeshAnchor in anchors { draw(anchor.identifier) }
    }

    private func keep(_ anchors: [ARAnchor], from session: ARSession) {
        guard onward.isEnabled else { return }
        let stood = session.currentFrame?.camera.transform.columns.3
        for case let anchor as ARMeshAnchor in anchors {
            guard let part = Self.copied(anchor) else { continue }
            let name = anchor.identifier
            if let was = kept[name] {
                // The phone thins a part out before it lets go of it. Less of a part that's out of sight isn't news.
                if let stood = stood, part.corners.count < was.corners.count, simd_distance(stood, part.at.columns.3) > Self.reach { continue }
            } else {
                // Walked back to, the phone starts a part again under a new name. The old one would stand twice.
                for (other, holder) in drawn {
                    guard let old = kept[other], simd_distance(old.at.columns.3, part.at.columns.3) < 0.05 else { continue }
                    camera.scene.removeAnchor(holder)
                    drawn[other] = nil
                    kept[other] = nil
                }
            }
            kept[name] = part
            if let holder = drawn.removeValue(forKey: name) { camera.scene.removeAnchor(holder) }
        }
    }

    private static func copied(_ anchor: ARMeshAnchor) -> Part? {
        let mesh = anchor.geometry
        let (corners, faces) = (mesh.vertices, mesh.faces)
        guard corners.count > 0, faces.count > 0, faces.bytesPerIndex == 4, faces.indexCountPerPrimitive == 3 else { return nil }
        var points = [SIMD3<Float>]()
        points.reserveCapacity(corners.count)
        let from = corners.buffer.contents().advanced(by: corners.offset)
        for i in 0..<corners.count {
            let c = from.advanced(by: i * corners.stride).assumingMemoryBound(to: (Float, Float, Float).self).pointee
            points.append(SIMD3<Float>(c.0, c.1, c.2))
        }
        let joined = Array(UnsafeBufferPointer(start: faces.buffer.contents().assumingMemoryBound(to: UInt32.self), count: faces.count * 3))
        var kinds = [UInt8](repeating: 0, count: (faces.count + 3) / 4 * 4)
        if let said = mesh.classification {
            let from = said.buffer.contents().advanced(by: said.offset)
            for i in 0..<min(faces.count, said.count) {
                kinds[i] = from.advanced(by: i * said.stride).assumingMemoryBound(to: UInt8.self).pointee
            }
        }
        return Part(points: points, corners: joined, kinds: kinds, at: anchor.transform)
    }

    /// Colours a part the phone has stopped colouring.
    private func draw(_ name: UUID) {
        guard let part = kept[name], drawn[name] == nil else { return }
        var shape = MeshDescriptor(name: "caught")
        shape.positions = MeshBuffers.Positions(part.points)
        shape.primitives = .triangles(part.corners)
        guard let mesh = try? MeshResource.generate(from: [shape]) else { return }
        let holder = AnchorEntity(world: part.at)
        holder.addChild(ModelEntity(mesh: mesh, materials: [Self.caught]))
        camera.scene.addAnchor(holder)
        drawn[name] = holder
    }

    @objc private func finished() {
        let parts = Array(kept.values)
        guard !parts.isEmpty else {
            said.text = "Nothing's been caught yet. \(Self.walk)"
            return
        }
        onward.isEnabled = false
        said.text = "Putting it together…"
        camera.session.pause()
        DispatchQueue.global(qos: .userInitiated).async {
            let made = Self.written(parts)
            DispatchQueue.main.async { self.finish(made, 0) }
        }
    }

    /// "SHSHAPE1", then for each part: how many corners and how many triangles (UInt32 each), the corners in metres where
    /// they stand (Float32 x, y, z), each triangle's three corners (UInt32), and what each triangle is (a byte, ARKit's own
    /// numbers, 0 for not known) filled up to a multiple of four.
    private static func written(_ parts: [Part]) -> Data {
        var out = Data("SHSHAPE1".utf8)
        for part in parts {
            var counts: [UInt32] = [UInt32(part.points.count), UInt32(part.corners.count / 3)]
            out.append(Data(bytes: &counts, count: 8))
            var placed = [Float]()
            placed.reserveCapacity(part.points.count * 3)
            for c in part.points {
                let p = part.at * simd_float4(c.x, c.y, c.z, 1)
                placed.append(p.x)
                placed.append(p.y)
                placed.append(p.z)
            }
            placed.withUnsafeBufferPointer { out.append($0) }
            part.corners.withUnsafeBufferPointer { out.append($0) }
            out.append(contentsOf: part.kinds)
        }
        return out
    }
}
#endif
