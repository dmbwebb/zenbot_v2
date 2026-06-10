import XCTest
import WebKit
import AVFoundation
@testable import ZenBot

/* Red/green for the real-device bug "meditation plays for ~0.2s then stops".
   WebKit's media process activates the app's audio session itself when the <audio>
   element starts. If the bridge ALSO calls setActive(true) when the JS 'play'
   message arrives (~0.2s later, the message round-trip), the activation interrupts
   the just-started playback and the sit freezes — on device only; the simulator's
   audio session is a stub, which is why PlaybackTests never caught it. */

private final class SpySession: AudioSessionControlling {
    var activateCount = 0
    func activate() { activateCount += 1 }
}

private final class FakeScriptMessage: WKScriptMessage {
    private let fakeBody: Any
    init(body: Any) { self.fakeBody = body; super.init() }
    override var body: Any { fakeBody }
}

final class AudioSessionBridgeTests: XCTestCase {

    func testPlayMessageMustNotTouchAudioSession() {
        let spy = SpySession()
        let bridge = AudioSessionBridge(session: spy)

        bridge.userContentController(WKUserContentController(),
                                     didReceive: FakeScriptMessage(body: "play"))

        XCTAssertEqual(spy.activateCount, 0,
            "activating the session on 'play' interrupts WebKit's already-started playback (the 0.2s freeze on device)")
    }

    func testInterruptionEndedReactivatesSession() {
        let spy = SpySession()
        let bridge = AudioSessionBridge(session: spy)

        withExtendedLifetime(bridge) {
            NotificationCenter.default.post(
                name: AVAudioSession.interruptionNotification, object: nil,
                userInfo: [AVAudioSessionInterruptionTypeKey:
                           AVAudioSession.InterruptionType.ended.rawValue])
        }

        XCTAssertEqual(spy.activateCount, 1,
            "after a call/Siri interruption ends, the session must be re-activated so the sit can resume")
    }
}
