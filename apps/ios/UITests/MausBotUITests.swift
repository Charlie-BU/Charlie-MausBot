import XCTest

@MainActor
final class MausBotUITests: XCTestCase {
    private let app = XCUIApplication()

    private func launch(_ mode: String = "--ui-fixture", extra: [String] = []) {
        continueAfterFailure = false
        app.launchArguments = [mode, "-AppleLanguages", "(zh-Hans)", "-AppleLocale", "zh_CN"] + extra
        app.launch()
    }

    private func element(_ id: String) -> XCUIElement {
        switch id {
        case "pair-address", "filter": app.textFields[id]
        case "pair-code": app.secureTextFields[id]
        case "composer", "draft-editor": app.textViews[id]
        default: app.descendants(matching: .any).matching(identifier: id).firstMatch
        }
    }

    @discardableResult
    private func visible(_ id: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        let target = element(id)
        XCTAssertTrue(target.waitForExistence(timeout: 6), "Missing \(id)", file: file, line: line)
        return target
    }

    private func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func checkSegmentWidth(_ name: String, inset: CGFloat, file: StaticString = #filePath, line: UInt = #line) {
        let control = visible(name, file: file, line: line)
        let frame = control.frame
        print("Segment \(name) \(frame), window \(app.frame)")
        XCTAssertEqual(frame.width, app.frame.width - 2 * inset, accuracy: 3, file: file, line: line)
        XCTAssertEqual(frame.midX, app.frame.midX, accuracy: 2, file: file, line: line)
    }

    private func captureConfirmation(_ name: String, from trigger: CGRect, cancel: XCUIElement, limit: CGFloat = 230,
                                     file: StaticString = #filePath, line: UInt = #line) {
        let choice = cancel.frame
        let gap = abs(choice.midY - trigger.midY)
        print("\(name) button \(trigger), cancel \(choice), gap \(gap)")
        XCTAssertTrue(trigger.intersects(app.frame), file: file, line: line)
        XCTAssertGreaterThan(choice.width, 0, file: file, line: line)
        XCTAssertLessThan(gap, limit, file: file, line: line)
        capture(name)
    }

    private func checkConfirmation(_ source: XCUIElement, _ captureName: String,
                                   file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(source.waitForExistence(timeout: 4), file: file, line: line)
        if !source.isHittable { app.swipeUp() }
        XCTAssertTrue(source.wait(for: \.isHittable, toEqual: true, timeout: 3), file: file, line: line)
        let trigger = source.frame
        source.tap()
        let cancel = app.buttons["取消"].firstMatch
        XCTAssertTrue(cancel.wait(for: \.isHittable, toEqual: true, timeout: 4), file: file, line: line)
        captureConfirmation(captureName, from: trigger, cancel: cancel, file: file, line: line)
        cancel.tap()
        XCTAssertTrue(source.wait(for: \.isHittable, toEqual: true, timeout: 4), file: file, line: line)
    }

    private func auditControls() throws {
        let previous = continueAfterFailure
        continueAfterFailure = true
        defer { continueAfterFailure = previous }
        try app.performAccessibilityAudit(for: [.hitRegion, .textClipped, .sufficientElementDescription, .trait])
    }

    private func checkKeyboardEdge(_ input: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        let keyboard = app.keyboards.firstMatch
        // The Pinyin keyboard exposes its left padding as a key. Test a real letter.
        let letter = keyboard.keys.matching(NSPredicate(format: "label MATCHES[c] %@", "[a-z]")).firstMatch
        guard keyboard.waitForExistence(timeout: 4),
              letter.wait(for: \.isHittable, toEqual: true, timeout: 4),
              app.frame.intersection(keyboard.frame).height >= 44 else {
            XCTFail("Software keyboard is offscreen or covered", file: file, line: line)
            return
        }
        // The iOS 27 keyboard element excludes the candidate row of the Pinyin keyboard.
        let panel = app.otherElements["inputView"].firstMatch
        let edge = panel.exists ? panel.frame.minY : keyboard.frame.minY
        let gap = edge - input.frame.maxY
        print("Keyboard top \(edge), composer text gap \(gap)")
        XCTAssertTrue((-2...42).contains(gap), "Input to keyboard distance \(gap)", file: file, line: line)
        XCTAssertTrue(input.isHittable, file: file, line: line)
    }

    @discardableResult
    private func enterDraft(_ text: String, in input: XCUIElement,
                            file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        input.tap()
        input.typeText(text)
        // typeText temporarily connects a hardware keyboard and moves the composer.
        checkKeyboardEdge(input, file: file, line: line)
        XCTAssertEqual(input.value as? String, text, file: file, line: line)
        let send = visible("send", file: file, line: line)
        XCTAssertTrue(send.wait(for: \.isHittable, toEqual: true, timeout: 3), file: file, line: line)
        return send
    }

    private func openPeer(_ id: String, file: StaticString = #filePath, line: UInt = #line) {
        let search = visible("search", file: file, line: line)
        let row = element("peer-" + id)
        // A row behind the floating footer can report a hit point that opens Search.
        if !row.exists || !row.isHittable || row.frame.maxY > search.frame.minY { app.swipeUp() }
        XCTAssertTrue(row.isHittable, file: file, line: line)
        XCTAssertLessThan(row.frame.midY, search.frame.minY, file: file, line: line)
        row.tap()
    }

    func testPairOnlyAfterBothFields() {
        launch("--ui-pair")
        visible("pair-scan")
        capture("首次配对")
        visible("pair-manual").tap()
        let connect = visible("pair-connect")
        XCTAssertFalse(connect.isEnabled)
        capture("输入配对信息")
        let address = visible("pair-address")
        address.tap()
        address.typeText("127.0.0.1:8080")
        XCTAssertFalse(connect.isEnabled)
        let credential = visible("pair-code")
        credential.tap()
        credential.typeText("123456")
        XCTAssertTrue(connect.isEnabled)
        capture("手动配对")
        address.tap()
        address.typeText("1")
        XCTAssertFalse(connect.isEnabled)
    }

    func testDraftBelongsToItsConversation() {
        launch()
        let chief = visible("chief")
        capture("工作区")
        chief.tap()
        let composer = visible("composer")
        capture("聊天")
        XCTAssertTrue(visible("live-call").isEnabled)
        let send = enterDraft("Keep this draft", in: composer)
        XCTAssertTrue(send.isEnabled)
        capture("草稿和键盘")
        visible("open-list").tap()
        visible("search").tap()
        visible("draft-plan/draft")
        capture("从搜索找回草稿")
        visible("close-panel").tap()
        visible("peer-read").tap()
        visible("live-call")
        XCTAssertFalse(element("send").exists)
        visible("open-list").tap()
        visible("chief").tap()
        XCTAssertEqual(visible("composer").value as? String, "Keep this draft")
        XCTAssertTrue(visible("send").isEnabled)
    }

    func testLongDraftRoundTrip() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        let lines = "Review\nFirst item\nSecond item\nLast item\nFinish"
        enterDraft(lines, in: input)
        let expand = visible("expand-editor")
        XCTAssertTrue(expand.wait(for: \.isHittable, toEqual: true, timeout: 3))
        expand.tap()
        let editor = visible("draft-editor")
        XCTAssertEqual(editor.value as? String, lines)
        editor.typeText("\n**Bold**\n- First\nSecond")
        capture("展开后即时排版")
        let result = editor.value as? String
        XCTAssertEqual(result, lines + "\nBold\n• First\n• Second")
        visible("collapse-editor").tap()
        XCTAssertEqual(visible("composer").value as? String, result)
        XCTAssertTrue(visible("send").isEnabled)
    }

    private func swatch(_ ink: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
        let color = element("ink-" + ink)
        if !color.exists || !color.isHittable { app.swipeUp() }
        XCTAssertTrue(color.isHittable, "Cannot reach " + ink, file: file, line: line)
        return color
    }

    func testIdentityPreviewAndDiscard() {
        launch()
        visible("chief").tap()
        visible("identity").tap()
        XCTAssertFalse(visible("save-bot").isEnabled)
        let avatar = visible("profile-preview")
        let atRest = avatar.frame.height
        visible("bot-name").tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 4))
        XCTAssertTrue(avatar.exists)
        XCTAssertGreaterThan(avatar.frame.height, 0)
        XCTAssertLessThanOrEqual(avatar.frame.height, atRest)
        capture("输入名称时保留形象")
        avatar.tap()
        visible("shape-clover").tap()
        let green = swatch("green")
        green.tap()
        XCTAssertTrue(green.isSelected)
        XCTAssertTrue(visible("save-bot").isEnabled)
        capture("预览形象")
        visible("close-panel").tap()
        visible("identity").tap()
        XCTAssertFalse(visible("save-bot").isEnabled)
        XCTAssertTrue(swatch("orange").isSelected)
        swatch("green").tap()
        visible("save-bot").tap()
        visible("composer")
        capture("换色后的历史消息")
        visible("identity").tap()
        XCTAssertTrue(swatch("green").isSelected)
        XCTAssertFalse(visible("save-bot").isEnabled)
    }

    func testOutgoingGlassFollowsAvatar() {
        launch()
        visible("chief").tap()
        visible("identity").tap()
        let sample = visible("bubble-preview")
        for ink in ["orange", "black", "brown", "red", "amber", "yellow", "green", "teal", "blue", "purple", "pink", "gray"] {
            let color = swatch(ink)
            if !color.isSelected { color.tap() }
            XCTAssertTrue(color.isSelected)
            XCTAssertEqual(sample.value as? String, color.label)
            XCTAssertTrue(sample.isHittable)
            print("Bubble \(ink) \(sample.frame) in \(app.frame)")
            capture("形象色-" + ink)
        }
        visible("close-panel").tap()
        XCTAssertTrue(visible("user-next").isHittable)
        capture("取消换色")
    }

    func testModelSelectionAndProviderAccounts() {
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        visible("model").tap()
        XCTAssertTrue(visible("model-claude-sonnet-5-5").isSelected)
        XCTAssertFalse(app.staticTexts["studio@example.org"].exists)
        XCTAssertFalse(app.staticTexts["long.account.name@example.org"].exists)
        let geminiCard = visible("account-antigravity")
        XCTAssertTrue(geminiCard.label.contains("剩余 62%"))
        XCTAssertLessThan(geminiCard.frame.height, 74)
        capture("模型与账号")
        let option = visible("model-claude-opus-5")
        option.tap()
        XCTAssertTrue(option.wait(for: \.isSelected, toEqual: true, timeout: 4))
        let level = visible("level-high")
        let options = visible("level-automatic").frame.union(level.frame)
        print("Reasoning choices \(options), window \(app.frame)")
        XCTAssertEqual(options.midX, app.frame.midX, accuracy: 3)
        XCTAssertEqual(options.width, app.frame.width - 60, accuracy: 5)
        level.tap()
        XCTAssertTrue(level.wait(for: \.isSelected, toEqual: true, timeout: 4))
        visible("account-quota").tap()
        XCTAssertTrue(app.staticTexts["每周"].waitForExistence(timeout: 3))
        capture("多窗口额度")
        visible("account-quota").tap()
        visible("model-provider").tap()
        visible("provider-local").tap()
        visible("model-local-vision").tap()
        XCTAssertTrue(visible("model-local-vision").isSelected)
        visible("level-low").tap()
        XCTAssertTrue(visible("level-low").isSelected)
        capture("本地服务推理档位")
        visible("manage-engines").tap()
        XCTAssertTrue(app.staticTexts["添加兼容服务"].waitForExistence(timeout: 4))
        capture("服务与登录")
        visible("manage-claude").tap()
        checkConfirmation(visible("测试连接"), "服务测试连接确认")
    }

    func testModelPermissionAnchors() {
        launch(extra: ["--ui-review", "--ui-confirm-model", "--ui-dark"])
        visible("chief").tap()
        visible("model").tap()
        func check(_ source: XCUIElement, _ name: String) {
            if !source.isHittable { app.swipeUp() }
            let trigger = source.frame
            source.tap()
            let confirm = app.buttons["切换并设为 Ask"].firstMatch
            XCTAssertTrue(confirm.waitForExistence(timeout: 4))
            XCTAssertLessThan(abs(confirm.frame.midY - trigger.midY), 274)
            let cancel = app.buttons["取消"].firstMatch
            captureConfirmation(name, from: trigger, cancel: cancel, limit: 274)
            cancel.tap()
            XCTAssertTrue(confirm.waitForNonExistence(timeout: 3))
        }
        check(visible("model-claude-opus-5"), "切换模型的权限确认")
        XCTAssertTrue(visible("model-claude-sonnet-5-5").isSelected)
        if !element("level-high").exists { visible("model-reasoning").tap() }
        let high = visible("level-high")
        check(high, "推理档位的权限确认")
        XCTAssertFalse(high.isSelected)
        high.swipeLeft()
        let last = visible("level-default")
        XCTAssertTrue(last.wait(for: \.isHittable, toEqual: true, timeout: 3))
        check(last, "横向翻阅档位后的权限确认")
        XCTAssertFalse(last.isSelected)
    }

    func testBusyModelAndWorkTime() {
        launch(extra: ["--ui-review"])
        openPeer("flow")
        let work = visible("working")
        XCTAssertTrue(work.label.contains("1:"), work.label)
        let draft = visible("composer")
        XCTAssertLessThanOrEqual(work.frame.maxY, draft.frame.minY)
        capture("工作中与计时")
        visible("model").tap()
        XCTAssertFalse(element("model-provider").exists)
        let level = visible("level-medium")
        level.tap()
        XCTAssertTrue(level.wait(for: \.isSelected, toEqual: true, timeout: 4))
        capture("下一轮推理强度")
    }

    func testPermissionConfirmation() {
        launch(extra: ["--ui-permission", "--ui-dark"])
        visible("chief")
        openPeer("art")
        visible("pending-action").tap()
        checkConfirmation(app.buttons["允许一次"].firstMatch, "允许一次确认")
        XCTAssertTrue(app.buttons["拒绝"].isHittable)
    }

    func testQuestionRequiresAnAnswer() {
        launch()
        visible("chief")
        openPeer("art")
        visible("pending-action").tap()
        XCTAssertFalse(visible("submit-answer").isEnabled)
        visible("answer-0-0").tap()
        XCTAssertTrue(visible("submit-answer").isEnabled)
        capture("待确认")
        visible("answer-0-0").tap()
        XCTAssertFalse(visible("submit-answer").isEnabled)
    }

    func testHomeAndWorkLayout() {
        launch(extra: ["--ui-review", "--ui-offline"])
        visible("chief")
        XCTAssertTrue(app.buttons["新建"].waitForExistence(timeout: 4))
        capture("01-离线首页")
        app.terminate()
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        let steps = visible("work-steps")
        XCTAssertEqual(steps.value as? String, "已收起")
        capture("02-工作完成")
        steps.tap()
        visible("work-step-steps")
        XCTAssertEqual(steps.value as? String, "已展开")
        capture("03-工作展开")
        visible("open-list").tap()
        visible("chief")
        XCUIDevice.shared.press(.home)
        app.activate()
        visible("chief")
        XCTAssertTrue(visible("peer-trip").isHittable)
        XCTAssertTrue(app.buttons["新建"].waitForExistence(timeout: 4))
        capture("04-返回首页")
        app.terminate()
        launch(extra: ["--ui-review", "--ui-tall-work"])
        visible("chief").tap()
        let multi = visible("work-steps")
        multi.tap()
        visible("work-step-steps")
        visible("work-step-steps-1")
        capture("05-多步工作展开")
    }

    func testInlineWorkAndCallRecord() {
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        let steps = visible("work-steps")
        XCTAssertTrue(steps.label.contains("15"))
        let answer = visible("reply-answer")
        let y = answer.frame.minY
        answer.tap()
        visible("bubble-actions")
        XCTAssertEqual(answer.frame.minY, y, accuracy: 2)
        capture("消息面板不改变列表位置")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.22)).tap()
        steps.tap()
        let tool = visible("work-step-steps")
        tool.tap()
        XCTAssertTrue(app.staticTexts["周五 14:00 产品走查"].waitForExistence(timeout: 3))
        XCTAssertEqual(answer.frame.minY, y, accuracy: 2)
        XCTAssertLessThan(visible("call-voice").frame.maxY, visible("composer").frame.minY)
        XCTAssertFalse(element("jump-to-latest").exists)
        capture("原位展开工作输入与输出")
        tool.tap()
        steps.tap()
        app.swipeUp()
        visible("call-voice").tap()
        XCTAssertTrue(app.staticTexts["我看一下日历。"].waitForExistence(timeout: 5))
        capture("通话详情")
    }

    func testTallWorkStaysAtBottom() {
        launch(extra: ["--ui-review", "--ui-tall-work"])
        visible("chief").tap()
        let last = visible("call-voice")
        let baseline = last.frame.maxY
        app.swipeDown()
        app.swipeUp()
        app.swipeUp()
        func checkBottom(_ name: String, line: UInt = #line) {
            capture(name)
            XCTAssertEqual(last.frame.maxY, baseline, accuracy: 2, line: line)
            XCTAssertFalse(element("jump-to-latest").exists, line: line)
        }
        checkBottom("手动滑回底部")
        visible("work-steps").tap()
        let step = visible("work-step-steps-6")
        checkBottom("展开工作过程")
        step.tap()
        XCTAssertTrue(app.buttons["复制输出"].firstMatch.waitForExistence(timeout: 4))
        checkBottom("展开长输出")
    }

    func testBlankChatTapDismissesKeyboard() {
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        let input = visible("composer")
        input.tap()
        checkKeyboardEdge(input)
        let last = visible("call-voice")
        capture("键盘已弹出")
        let x = app.frame.maxX - 24
        XCTAssertGreaterThan(x, last.frame.maxX)
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: last.frame.midY)).tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4))
        XCTAssertTrue(last.isHittable)
        XCTAssertFalse(element("jump-to-latest").exists)
        capture("轻点聊天空白收起键盘")
    }

    func testWorkExpansionWhileReadingHistory() {
        launch(extra: ["--ui-review", "--ui-tall-work"])
        visible("chief").tap()
        let steps = visible("work-steps")
        steps.tap()
        let tool = visible("work-step-steps")
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.45))
        start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: 154)),
                    withVelocity: .slow, thenHoldForDuration: 0.25)
        let jump = visible("jump-to-latest")
        let y = steps.frame.minY
        tool.tap()
        XCTAssertTrue(app.staticTexts["周五 14:00 产品走查"].waitForExistence(timeout: 3))
        XCTAssertEqual(steps.frame.minY, y, accuracy: 2)
        XCTAssertTrue(jump.isHittable)
    }

    func testDraftFilesAboveBothEditors() {
        launch(extra: ["--ui-files"])
        visible("chief").tap()
        let field = visible("composer")
        let photo = app.buttons["移除 山间.png"]
        let document = app.buttons["移除 发布清单.pdf"]
        XCTAssertTrue(document.waitForExistence(timeout: 3))
        XCTAssertTrue(photo.exists)
        XCTAssertLessThan(visible("draft-files").frame.maxY, field.frame.minY)
        capture("文件与图片在输入框上方")
        visible("add").tap()
        app.buttons["展开输入框"].tap()
        let expanded = visible("draft-editor")
        let strip = visible("expanded-files")
        capture("展开编辑器的附件条")
        XCTAssertLessThan(strip.frame.maxY, expanded.frame.minY)
        strip.buttons["移除 山间.png"].tap()
        XCTAssertTrue(photo.waitForNonExistence(timeout: 3))
        visible("collapse-editor").tap()
        XCTAssertTrue(field.waitForExistence(timeout: 4))
        XCTAssertTrue(document.exists)
        document.tap()
        XCTAssertTrue(element("draft-files").waitForNonExistence(timeout: 3))
        XCTAssertEqual(field.value as? String, "确认附件")
    }

    private func verifySamplePage(file: StaticString = #filePath, line: UInt = #line) {
        let preview = visible("file-preview", file: file, line: line)
        XCTAssertGreaterThan(preview.frame.height, app.frame.height * 0.70, file: file, line: line)
        // Quick Look can expose a valid container before it has drawn a page.
        // Check the sample's green artwork, white paper and dark lettering together.
        let deadline = Date().addingTimeInterval(6)
        repeat {
            guard let pixels = preview.screenshot().image.cgImage else { break }
            let width = 120, height = 180
            var samples = [UInt8](repeating: 0, count: width * height * 4)
            let drew = samples.withUnsafeMutableBytes { bytes in
                guard let context = CGContext(data: bytes.baseAddress, width: width, height: height, bitsPerComponent: 8,
                                              bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
                context.interpolationQuality = .medium
                context.draw(pixels, in: CGRect(x: 0, y: 0, width: width, height: height))
                return true
            }
            guard drew else { break }
            var green = 0, paper = 0, ink = 0
            for i in stride(from: 0, to: samples.count, by: 4) {
                let r = Int(samples[i]), g = Int(samples[i + 1]), b = Int(samples[i + 2])
                if g - r > 45 && g - b > 20 { green += 1 }
                if min(r, g, b) > 228 { paper += 1 }
                let x = (i / 4) % width, y = (i / 4) / width
                if (10..<80).contains(x), (76..<113).contains(y), max(r, g, b) < 158 { ink += 1 }
            }
            if green > 100 && paper > 9_000 && ink > 18 { return }
        } while Date() < deadline
        capture("未能读到样例页面")
        XCTFail("The sample PDF should show its green illustration, white page and list", file: file, line: line)
    }

    func testPreviewBeforeAndAfterSending() {
        launch(extra: ["--ui-files", "--ui-dark"])
        visible("chief").tap()
        let original = visible("composer")
        let photo = app.buttons["预览 山间.png"].firstMatch
        XCTAssertTrue(photo.waitForExistence(timeout: 4))
        photo.tap()
        let image = visible("gallery-image")
        XCTAssertEqual(image.frame.width, app.frame.width, accuracy: 3)
        let center = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        center.doubleTap()
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "已放大"), object: image)], timeout: 4), .completed)
        capture("发送前放大图片")
        visible("close-gallery").tap()
        XCTAssertTrue(photo.wait(for: \.isHittable, toEqual: true, timeout: 4))
        visible("add").tap()
        app.buttons["展开输入框"].tap()
        let editor = visible("draft-editor")
        let strip = visible("expanded-files")
        strip.buttons["预览 发布清单.pdf"].tap()
        verifySamplePage()
        XCTAssertTrue(app.buttons["保存或分享"].exists)
        capture("草稿直接预览 PDF")
        visible("close-panel").tap()
        XCTAssertTrue(editor.wait(for: \.isHittable, toEqual: true, timeout: 4))
        XCTAssertEqual(editor.value as? String, "确认附件")
        strip.buttons["预览 山间.png"].tap()
        visible("gallery-image")
        capture("展开草稿全屏看图")
        visible("close-gallery").tap()
        visible("collapse-editor").tap()
        XCTAssertTrue(original.waitForExistence(timeout: 5))
        XCTAssertEqual(original.value as? String, "确认附件")
        visible("send").tap()
        let sent = app.buttons["打开 山间.png"].firstMatch
        XCTAssertTrue(sent.waitForExistence(timeout: 5))
        sent.tap()
        visible("gallery-image")
        capture("发送后打开原图")
        visible("close-gallery").tap()
        let document = app.buttons["打开 发布清单.pdf"].firstMatch
        if !document.isHittable { app.swipeDown() }
        document.tap()
        verifySamplePage()
        capture("发送后直接查看 PDF")
        visible("close-panel").tap()
        XCTAssertTrue(original.waitForExistence(timeout: 4))
    }

    func testGalleryMenuFollowsPress() {
        launch(extra: ["--ui-review", "--ui-dark"])
        openPeer("trip")
        visible("打开 山间.png").tap()
        let image = visible("gallery-image")
        let center = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        center.doubleTap()
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "已放大"), object: image)], timeout: 4), .completed)
        for (x, y) in [(0.24, 0.30), (0.85, 0.76)] {
            let point = app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
            point.press(forDuration: 0.7)
            let copy = app.buttons["复制"].firstMatch
            XCTAssertTrue(copy.waitForExistence(timeout: 4))
            let save = app.buttons["保存"].firstMatch
            let share = app.buttons["分享"].firstMatch
            XCTAssertTrue(save.exists && share.exists)
            XCTAssertLessThan(copy.frame.midY, save.frame.midY)
            XCTAssertLessThan(save.frame.midY, share.frame.midY)
            let frame = copy.frame.union(share.frame)
            let p = point.screenPoint
            print("Gallery press \(p), actions \(frame)")
            XCTAssertTrue(app.frame.contains(frame))
            XCTAssertTrue(frame.insetBy(dx: -43, dy: -43).contains(p), "\(frame) near \(p)")
            capture(y < 0.5 ? "10 放大图片左上长按" : "10 放大图片右下长按")
            copy.tap()
            XCTAssertTrue(copy.waitForNonExistence(timeout: 3))
        }
        visible("close-gallery").tap()
    }

    func testFullScreenGallery() {
        launch(extra: ["--ui-review"])
        openPeer("trip")
        let entry = app.buttons["打开 山间.png"]
        XCTAssertTrue(entry.waitForExistence(timeout: 4))
        capture("图组")
        entry.tap()
        let page = visible("gallery-page")
        XCTAssertTrue(page.label.contains("1 / 3"))
        let center = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        center.doubleTap()
        let image = visible("gallery-image")
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "已放大"), object: image)], timeout: 2), .completed)
        capture("双击放大")
        center.doubleTap()
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "适应屏幕"), object: image)], timeout: 3), .completed)
        image.pinch(withScale: 2.3, velocity: 2.5)
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "已放大"), object: image)], timeout: 3), .completed)
        image.pinch(withScale: 0.3, velocity: -2.5)
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "适应屏幕"), object: image)], timeout: 3), .completed)
        app.swipeLeft()
        XCTAssertTrue(page.wait(for: \.label, toEqual: "2 / 3", timeout: 3))
        capture("全屏翻页")
        let copy = app.buttons["复制"].firstMatch
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.2)).press(forDuration: 0.7)
        XCTAssertFalse(copy.exists)
        let point = app.coordinate(withNormalizedOffset: CGVector(dx: 0.74, dy: 0.52))
        point.press(forDuration: 0.7)
        XCTAssertTrue(app.buttons["保存"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.buttons["分享"].exists)
        let frame = copy.frame.union(app.buttons["分享"].frame)
        print("Gallery press \(point.screenPoint), actions \(frame)")
        XCTAssertTrue(frame.insetBy(dx: -43, dy: -43).contains(point.screenPoint))
        capture("图片菜单")
        copy.tap()
        XCTAssertTrue(app.staticTexts["已复制图片"].waitForExistence(timeout: 2))
        visible("close-gallery").tap()
        XCTAssertTrue(entry.waitForExistence(timeout: 3))
    }

    #if targetEnvironment(simulator)
    func testSimulatedNotificationTap() {
        launch(extra: ["--ui-review", "--ui-system-alert"])
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = system.alerts.buttons.matching(NSPredicate(format: "label IN %@", ["允许", "Allow"])).firstMatch
        if allow.waitForExistence(timeout: 2) { allow.tap() }
        XCUIDevice.shared.press(.home)
        let notification = system.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS '小满有新的测试回复'")).firstMatch
        XCTAssertTrue(notification.waitForExistence(timeout: 12))
        XCTAssertTrue(notification.wait(for: \.isHittable, toEqual: true, timeout: 3))
        capture("系统横幅模拟载荷")
        notification.tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 5))
        visible("reply-quote")
        XCTAssertTrue(visible("identity").label.contains("小满"))
        capture("从系统通知回到对应对话")
    }

    func testSaveAndShareOriginal() {
        launch(extra: ["--ui-review"])
        openPeer("trip")
        let entry = app.buttons["打开 山间.png"]
        XCTAssertTrue(entry.waitForExistence(timeout: 4))
        entry.tap()
        visible("gallery-image")
        let center = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        center.press(forDuration: 0.7)
        app.buttons["保存"].tap()
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let allow = system.alerts.buttons.matching(NSPredicate(format: "label IN %@", ["允许", "Allow", "允许添加", "Allow Add Only"])).firstMatch
        let saved = app.staticTexts["已保存到照片"]
        if !saved.waitForExistence(timeout: 1.25), allow.waitForExistence(timeout: 3) { allow.tap() }
        XCTAssertTrue(saved.exists || saved.waitForExistence(timeout: 5))
        capture("原图已写入模拟器照片")
        center.press(forDuration: 0.7)
        app.buttons["分享"].tap()
        let share = app.otherElements["ActivityListView"]
        let title = app.staticTexts.matching(NSPredicate(format: "label CONTAINS '山间'")).firstMatch
        let appeared = share.waitForExistence(timeout: 4) || title.waitForExistence(timeout: 2)
        XCTAssertTrue(appeared)
        let close = app.buttons.matching(NSPredicate(format: "label IN %@", ["关闭", "Close", "取消", "Cancel"])).firstMatch
        let dismissButton = close.waitForExistence(timeout: 4) && close.wait(for: \.isHittable, toEqual: true, timeout: 4)
        XCTAssertTrue(dismissButton || share.isHittable || title.isHittable)
        capture("系统分享原图")
        if dismissButton { close.tap() } else { app.swipeDown() }
        XCTAssertTrue(visible("close-gallery").wait(for: \.isHittable, toEqual: true, timeout: 4))
        center.tap()
        XCTAssertTrue(entry.wait(for: \.isHittable, toEqual: true, timeout: 4))
    }
    #endif

    private func openTool(_ name: String) {
        launch(extra: ["--ui-review", "--ui-dark"])
        visible("chief").tap()
        visible("chat-tools").tap()
        let entry = app.buttons[name].firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 4))
        entry.tap()
    }

    func testBotMenuAndSearch() {
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        visible("chat-tools").tap()
        let order = ["查找消息", "定时任务", "Skills", "记忆", "跟进", "浏览器"]
        var prior: CGFloat = 0
        for name in order {
            let button = app.buttons[name].firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: 3))
            XCTAssertGreaterThan(button.frame.midY, prior)
            prior = button.frame.midY
        }
        capture("对话工具菜单")
        app.buttons["查找消息"].tap()
        let field = visible("filter")
        field.tap()
        field.typeText("2")
        let hit = visible("hit-row-2")
        capture("按天分组搜索")
        hit.tap()
        let target = visible("reply-row-2")
        XCTAssertTrue(target.wait(for: \.isHittable, toEqual: true, timeout: 3))
        let latest = visible("jump-to-latest")
        XCTAssertEqual(latest.frame.midX, app.frame.midX, accuracy: 2)
        capture("定位到搜索的消息")
        latest.tap()
        XCTAssertTrue(visible("call-voice").wait(for: \.isHittable, toEqual: true, timeout: 4))
        visible("chat-tools").tap()
        app.buttons["查找消息"].tap()
        XCTAssertEqual(visible("filter").value as? String, "2")
        visible("hit-row-2")
    }

    func testBuiltInBrowserInPageWatchOperateAndInputs() throws {
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        visible("chat-tools").tap()
        let browserMenuButton = app.buttons["浏览器"].firstMatch
        XCTAssertTrue(browserMenuButton.waitForExistence(timeout: 4))
        browserMenuButton.tap()

        XCTAssertGreaterThan(app.frame.height, app.frame.width, "Browser runs in normal portrait presentation")
        XCTAssertFalse(element("browser-watch-fullscreen").exists)
        XCTAssertFalse(element("browser-watch-landscape").exists)
        XCTAssertFalse(element("browser-take-fullscreen").exists)
        XCTAssertFalse(element("browser-exit-fullscreen").exists)
        XCTAssertFalse(element("browser-rotate").exists)

        let moreMenu = visible("browser-more-menu")
        XCTAssertTrue(moreMenu.images["ellipsis"].exists, "Top-right menu reuses un-circled horizontal ellipsis icon")
        XCTAssertFalse(moreMenu.images["ellipsis.circle"].exists)

        let pill = visible("browser-control-pill")
        XCTAssertTrue(pill.label.contains("接管操作"))
        XCTAssertFalse(pill.isSelected)

        let topTabs = visible("browser-top-tabs")
        let stage = visible("browser-stage")
        let addressBar = visible("browser-address-bar")
        let restingBottomMinY = addressBar.frame.minY
        XCTAssertLessThanOrEqual(topTabs.frame.maxY, stage.frame.minY + 8, "Tabs sit above the browser viewport")
        XCTAssertGreaterThan(restingBottomMinY, app.frame.height * 0.80, "Address bar starts anchored at the bottom")

        let tab2Initial = visible("browser-tab-t2")
        let newTabInitial = visible("browser-new-tab")
        XCTAssertLessThanOrEqual(abs(newTabInitial.frame.minX - tab2Initial.frame.maxX), 16,
                                 "New-tab '+' follows immediately after the last tab in multi-tab state")
        try auditControls()
        capture("1-浏览器竖屏观看与多标签")

        pill.tap()
        XCTAssertTrue(pill.wait(for: \.isSelected, toEqual: true, timeout: 4))
        XCTAssertTrue(pill.label.contains("交还"))
        XCTAssertGreaterThan(app.frame.height, app.frame.width, "Takeover stays directly in portrait page without full-screen rotation")

        moreMenu.tap()
        XCTAssertTrue(app.buttons["前进"].firstMatch.waitForExistence(timeout: 3))
        XCTAssertFalse(app.buttons["切换竖屏操作"].exists)
        XCTAssertFalse(app.buttons["切换横向全屏"].exists)
        app.buttons["前进"].firstMatch.tap()

        visible("browser-tab-close-t1").tap()
        XCTAssertTrue(element("browser-tab-t1").waitForNonExistence(timeout: 3))
        let singleTab = visible("browser-tab-t2")
        let singlePlus = visible("browser-new-tab")
        XCTAssertLessThanOrEqual(abs(singlePlus.frame.minX - singleTab.frame.maxX), 16,
                                 "With a single tab, '+' stays right next to that tab")
        XCTAssertLessThan(singlePlus.frame.maxX, app.frame.width - 100,
                          "Single-tab '+' is not pinned to the far right edge of the screen")
        capture("2-单标签页紧邻加号与接管态")

        singlePlus.tap()
        visible("browser-tab-t3")
        let addedTabClose = visible("browser-tab-close-t3")
        let multiPlus = visible("browser-new-tab")
        XCTAssertLessThanOrEqual(abs(multiPlus.frame.minX - addedTabClose.frame.maxX), 16,
                                 "After adding a tab, '+' follows immediately after the new last tab capsule")

        visible("browser-keyboard-toggle").tap()
        if app.buttons["Continue"].exists { app.buttons["Continue"].tap() }
        if app.buttons["继续"].exists { app.buttons["继续"].tap() }
        let typeInput = visible("browser-type-input")
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 4),
                      "Tapping keyboard toggle pops up the software keyboard automatically")
        XCTAssertLessThanOrEqual(typeInput.frame.height, 52,
                                 "Remote typing input stays compact (~44pt) and never inflates into a giant oval")
        XCTAssertGreaterThan(visible("browser-stage").frame.height, 220,
                             "Webpage stage keeps generous height above compact typing bar")
        checkKeyboardEdge(typeInput)
        typeInput.typeText("你好世界X")
        if app.buttons["Continue"].exists { app.buttons["Continue"].tap() }
        if app.buttons["继续"].exists { app.buttons["继续"].tap() }
        checkKeyboardEdge(typeInput)
        capture("3-接管紧凑输入栏与中文输入")
        visible("browser-type-send").tap()
        typeInput.typeText("\u{8}\n")
        let secretToggle = visible("browser-secret-toggle")
        XCTAssertFalse(secretToggle.isSelected)
        secretToggle.tap()
        XCTAssertTrue(secretToggle.isSelected)
        visible("browser-type-close").tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4),
                      "Closing typing bar dismisses the software keyboard")
        XCTAssertEqual(visible("browser-address-bar").frame.minY, restingBottomMinY, accuracy: 6,
                       "Bottom bar returns to bottom after closing typing keyboard")

        visible("browser-address-bar").tap()
        if app.buttons["Continue"].exists { app.buttons["Continue"].tap() }
        if app.buttons["继续"].exists { app.buttons["继续"].tap() }
        let addressInput = visible("browser-address-input")
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 4))
        XCTAssertGreaterThan(addressInput.frame.minY, visible("browser-top-tabs").frame.maxY + 120,
                             "URL editor never jumps to the top of the screen")
        checkKeyboardEdge(addressInput)
        if app.buttons["清空网址"].exists { app.buttons["清空网址"].tap() }
        addressInput.typeText("airjelly-team.com")
        checkKeyboardEdge(addressInput)
        capture("4-底部URL编辑栏紧贴键盘")

        visible("browser-address-cancel").tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4))
        XCTAssertEqual(visible("browser-address-bar").frame.minY, restingBottomMinY, accuracy: 6,
                       "Cancelling URL editing returns bar to bottom")

        visible("browser-address-bar").tap()
        let addressInput2 = visible("browser-address-input")
        if app.buttons["清空网址"].exists { app.buttons["清空网址"].tap() }
        addressInput2.typeText("airjelly-team.com")
        visible("browser-address-go").tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4))
        let settledAddress = visible("browser-address-bar")
        XCTAssertEqual(settledAddress.frame.minY, restingBottomMinY, accuracy: 6,
                       "Submitting URL returns address bar to bottom")
        XCTAssertTrue(settledAddress.label.contains("airjelly-team.com"))

        visible("browser-control-pill").tap()
        XCTAssertTrue(pill.wait(for: \.isSelected, toEqual: false, timeout: 4))
        XCTAssertTrue(pill.label.contains("接管操作"), "Handing back returns to watch state right in the same page")
        try auditControls()
        capture("5-交还后回到观看态")

        visible("close-panel").tap()
        visible("composer")

        visible("open-list").tap()
        openPeer("team")
        visible("chat-tools").tap()
        XCTAssertTrue(app.buttons["查找消息"].firstMatch.waitForExistence(timeout: 4))
        XCTAssertFalse(app.buttons["浏览器"].exists, "Group chats must not show a bot browser item")
    }

    func testPinAndAutomaticPagination() {
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        visible("call-voice")
        visible("pinned-jump").tap()
        let mark = visible("user-row-1")
        XCTAssertTrue(mark.wait(for: \.isHittable, toEqual: true, timeout: 4))
        let latest = visible("jump-to-latest")
        XCTAssertEqual(latest.frame.midX, app.frame.midX, accuracy: 2)
        capture("定位到最早的置顶消息")
        let y = mark.frame.minY
        let point = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.48))
        point.press(forDuration: 0.05, thenDragTo: point.withOffset(CGVector(dx: 0, dy: 42)),
                    withVelocity: .slow, thenHoldForDuration: 0.25)
        let next = visible("reply-row-2")
        capture("补入历史后保持阅读位置")
        print("Paging anchor y \(y) → \(mark.frame.minY), next message at \(next.frame.minY)")
        XCTAssertTrue(next.isHittable)
        XCTAssertEqual(mark.frame.minY, y, accuracy: 2)
        // Keep the first gesture short of the prefetch threshold. If the
        // first gesture loads a page, the second scrolls into that new page.
        func revealPriorPage() {
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.55, dy: 0.25))
            for amount in [0.30, 0.55] {
                let end = start.withOffset(CGVector(dx: 0, dy: app.frame.height * amount))
                start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .fast, thenHoldForDuration: 0.45)
            }
        }
        revealPriorPage()
        let second = visible("reply-row--11")
        XCTAssertTrue(second.wait(for: \.isHittable, toEqual: true, timeout: 4))
        capture("自动载入的上一页")
        print("Next page anchor y \(second.frame.minY)")
        XCTAssertEqual(second.frame.minY, y, accuracy: 2)
        revealPriorPage()
        XCTAssertTrue(visible("reply-row--22").wait(for: \.isHittable, toEqual: true, timeout: 4))
        capture("连续补入第二页")
        latest.tap()
        XCTAssertTrue(visible("call-voice").wait(for: \.isHittable, toEqual: true, timeout: 4))
    }

    func testPartiallyVisiblePageAnchor() {
        launch(extra: ["--ui-review", "--ui-partial-pin"])
        visible("chief").tap()
        visible("call-voice")
        visible("pinned-jump").tap()
        let mark = visible("reply-row-2")
        XCTAssertTrue(mark.wait(for: \.isHittable, toEqual: true, timeout: 4))
        let y = mark.frame.minY
        let point = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.48))
        // Keep a sub-row drag long enough for UIKit to sample the pan even on a busy simulator.
        point.press(forDuration: 0.08, thenDragTo: point.withOffset(CGVector(dx: 0, dy: 44)),
                    withVelocity: XCUIGestureVelocity(rawValue: 80), thenHoldForDuration: 0.55)
        capture("分页保留半条消息")
        let delta = mark.frame.minY - y
        print("Partial page movement \(delta)")
        XCTAssertTrue((15...48).contains(delta))
        XCTAssertTrue(visible("user-row-1").isHittable)
        point.press(forDuration: 0.05, thenDragTo: point.withOffset(CGVector(dx: 0, dy: 200)),
                    withVelocity: .slow, thenHoldForDuration: 0.3)
        XCTAssertTrue(visible("reply-row--1").isHittable)
    }

    func testChatRoutineLinks() {
        launch(extra: ["--ui-review", "--ui-routine-links", "--ui-dark"])
        visible("chief").tap()
        let created = visible("routine-card-created")
        capture("11 聊天中的定时任务卡片")
        created.tap()
        let detail = app.staticTexts["汇总今日发布安排和待确认事项。"]
        XCTAssertTrue(detail.waitForExistence(timeout: 6))
        XCTAssertTrue(app.staticTexts["每日产品简报"].exists)
        XCTAssertTrue(app.buttons["编辑"].isHittable)
        capture("11 通过任务标识打开详情")
        visible("close-panel").tap()
        visible("routine-badge-delivery").tap()
        XCTAssertTrue(detail.waitForExistence(timeout: 5))
        visible("routine-run-recent")
        app.swipeUp()
        visible("table-row-2")
        capture("11 通过聊天标记展开本次运行")
        visible("close-panel").tap()
        visible("routine-card-receipt").tap()
        XCTAssertTrue(app.staticTexts["周五走查提醒"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.buttons["立即运行"].isHittable)
        XCTAssertFalse(detail.exists)
        visible("close-panel").tap()
        let missing = visible("routine-card-missing")
        if !missing.isHittable { app.swipeDown() }
        missing.tap()
        visible("routine-snapshot")
        XCTAssertTrue(app.staticTexts["核对发布事项与参会名单。"].exists)
        XCTAssertFalse(app.buttons["立即运行"].exists)
        XCTAssertFalse(app.staticTexts["其他 Bot 的任务"].exists)
        capture("11 已不可用任务保留原消息")
    }

    func testBotRoutines() {
        openTool("定时任务")
        let row = visible("routine-brief")
        XCTAssertTrue(visible("routine-review").exists)
        XCTAssertFalse(element("routine-unused").exists)
        capture("当前 Bot 的定时任务")
        row.tap()
        XCTAssertTrue(app.staticTexts["汇总今日发布安排和待确认事项。"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.buttons["编辑"].exists)
        capture("定时任务详情和运行记录")
        let run = visible("routine-run-recent")
        if !run.isHittable { app.swipeUp() }
        run.tap()
        app.swipeUp()
        visible("table-row-2")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '两项提醒均已恢复。 已复核'")).firstMatch.exists)
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '**'")).firstMatch.exists)
        capture("02 定时任务的表格链接和加粗")
        let delete = app.buttons["删除任务"].firstMatch
        if !delete.isHittable { app.swipeDown() }
        let trigger = delete.frame
        XCTAssertGreaterThanOrEqual(trigger.height, 44)
        delete.tap()
        let cancel = visible("取消")
        captureConfirmation("任务删除确认", from: trigger, cancel: cancel, limit: 205)
        cancel.tap()
        XCTAssertTrue(delete.wait(for: \.isHittable, toEqual: true, timeout: 4))
    }

    func testRunListAndInboxWidths() {
        launch(extra: ["--ui-review", "--ui-dark"])
        visible("inbox").tap()
        checkSegmentWidth("inbox-tabs", inset: 18)
        capture("07 收件箱分段选择")
        app.buttons["已完成"].tap()
        XCTAssertTrue(app.staticTexts["暂无已完成的消息"].waitForExistence(timeout: 3))
        capture("07 已完成")
        visible("close-panel").tap()
        visible("chief").tap()
        visible("chat-tools").tap()
        app.buttons["定时任务"].firstMatch.tap()
        let run = visible("routine-run-recent")
        if !run.isHittable { app.swipeUp() }
        XCTAssertTrue(run.isHittable)
        capture("03 长标题运行记录")
        let create = visible("new-routine")
        if !create.isHittable { app.swipeDown() }
        create.tap()
        checkSegmentWidth("routine-frequency", inset: 20)
        app.buttons["每周"].tap()
        XCTAssertTrue(app.buttons["周一"].waitForExistence(timeout: 4))
        capture("每周定时任务频率")
    }

    func testBotSkills() {
        openTool("Skills")
        let row = visible("skill-design-review")
        capture("技能列表")
        row.tap()
        XCTAssertTrue(app.staticTexts["逐项检查字号、垂直间距和操作反馈。"].waitForExistence(timeout: 4))
        capture("技能详情")
        checkConfirmation(app.buttons["停用技能"].firstMatch, "停用技能确认")
    }

    func testBotMemory() {
        openTool("记忆")
        let file = visible("long-memory")
        checkSegmentWidth("memory-tabs", inset: 16)
        capture("记忆容量与文件")
        app.buttons["变更记录"].tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS 'MEMORY.md'")).firstMatch.waitForExistence(timeout: 3))
        capture("记忆变更记录")
        app.buttons["文件"].tap()
        file.tap()
        XCTAssertTrue(app.staticTexts["周报用简体中文，先写结论。"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.buttons["编辑"].exists)
        let edit = app.buttons["编辑"].firstMatch
        print("Memory action edit \(edit.frame)")
        XCTAssertGreaterThan(edit.frame.width, edit.frame.height + 6)
        capture("05 记忆详情")
        edit.tap()
        let editor = visible("memory-editor")
        let cancel = app.buttons["取消"].firstMatch
        let save = app.buttons["保存"].firstMatch
        print("Memory actions cancel \(cancel.frame), save \(save.frame)")
        XCTAssertGreaterThan(cancel.frame.width, cancel.frame.height + 6)
        XCTAssertGreaterThan(save.frame.width, save.frame.height + 6)
        XCTAssertFalse(save.isEnabled)
        editor.tap()
        editor.typeText("·")
        XCTAssertTrue(save.isEnabled)
        capture("04 记忆编辑")
        let trigger = cancel.frame
        cancel.tap()
        let keep = visible("继续编辑")
        captureConfirmation("取消编辑二次确认", from: trigger, cancel: keep)
        keep.tap()
        XCTAssertTrue(editor.wait(for: \.isHittable, toEqual: true, timeout: 4))
        cancel.tap()
        visible("放弃修改").tap()
        XCTAssertTrue(edit.waitForExistence(timeout: 4))
    }

    func testBotFollowUps() {
        openTool("跟进")
        let row = visible("follow-launch")
        let menu = visible("follow-menu-launch")
        XCTAssertFalse(element("follow-noise").exists)
        XCTAssertEqual(row.frame.midY, menu.frame.midY, accuracy: 5)
        XCTAssertLessThanOrEqual(row.frame.maxX, menu.frame.minX + 1)
        let trigger = menu.frame
        menu.tap()
        XCTAssertTrue(app.buttons["停止跟进"].waitForExistence(timeout: 4))
        capture("跟进管理菜单")
        app.buttons["停止跟进"].tap()
        XCTAssertTrue(app.buttons["取消"].waitForExistence(timeout: 3))
        captureConfirmation("跟进的停止确认", from: trigger, cancel: app.buttons["取消"], limit: 216)
        app.buttons["取消"].tap()
        row.tap()
        XCTAssertTrue(app.staticTexts["发布清单已核对，等待设计确认。"].waitForExistence(timeout: 4))
        capture("跟进概览")
        let evidence = app.staticTexts["走查清单已更新到第 3 版。"]
        if !evidence.isHittable { app.swipeUp() }
        capture("跟进详情")
        XCTAssertTrue(evidence.waitForExistence(timeout: 4))
        XCTAssertTrue(app.staticTexts["已检查发布计划。"].waitForExistence(timeout: 3))
    }

    func testLongPressSelectionFade() {
        launch(extra: ["--ui-review", "--ui-dark"])
        openPeer("read")
        let bubble = visible("reply-quote")
        bubble.press(forDuration: 0.7)
        let actions = visible("selection-actions")
        XCTAssertTrue(actions.isHittable)
        for title in ["引用", "添加评论", "完成"] {
            let button = app.buttons[title].firstMatch
            XCTAssertTrue(button.isHittable)
            print("Selection action \(title) \(button.frame)")
            XCTAssertGreaterThanOrEqual(button.frame.width, 44)
            XCTAssertGreaterThanOrEqual(button.frame.height, 44)
        }
        capture("09 长按引用与评论")
        app.buttons["完成"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.88)).tap()
        XCTAssertTrue(actions.waitForNonExistence(timeout: 3))
        XCTAssertTrue(bubble.waitForExistence(timeout: 4))
        capture("09 退出选区")
        bubble.press(forDuration: 0.65)
        visible("引用").tap()
        visible("draft-files")
        XCTAssertTrue(element("selection-actions").waitForNonExistence(timeout: 3))
        capture("长按引用后进入草稿")
    }

    func testHomeAndSelection() {
        launch(extra: ["--ui-review"])
        let pinned = visible("peer-trip")
        XCTAssertLessThan(pinned.frame.minY, visible("peer-read").frame.minY)
        capture("主列表")
        openPeer("read")
        let bubble = visible("reply-quote")
        XCTAssertTrue(app.staticTexts["早间简报"].exists)
        XCTAssertTrue(app.staticTexts["主动式"].exists)
        for i in 1...4 {
            XCTAssertLessThanOrEqual(visible("table-row-\(i-1)").frame.maxY, visible("table-row-\(i)").frame.minY + 1)
        }
        capture("中文表格")
        bubble.tap()
        visible("select-quote").tap()
        capture("开启选区")
        let passage = visible("selected-passage")
        XCTAssertTrue(passage.isHittable)
        capture("原文选区")
        app.buttons["添加评论"].firstMatch.tap()
        let comment = visible("citation-comment")
        comment.tap()
        comment.typeText("Check spacing")
        app.buttons["加入草稿"].tap()
        visible("draft-files")
        XCTAssertTrue(element("jump-to-latest").waitForNonExistence(timeout: 3))
        capture("带评论的引用")
        visible("open-list").tap()
        XCTAssertFalse(visible("peer-read").isSelected)
        capture("返回无选中底色")
        let row = visible("peer-trip")
        XCTAssertTrue(row.isHittable)
        let trigger = row.frame
        row.press(forDuration: 1.2)
        XCTAssertTrue(app.buttons["取消置顶"].waitForExistence(timeout: 4))
        let items = ["取消置顶", "设为总协调机器人", "移至部门", "标记为未读", "删除"].map { app.buttons[$0].firstMatch }
        for (before, after) in zip(items, items.dropFirst()) {
            XCTAssertTrue(after.exists)
            XCTAssertLessThan(before.frame.midY, after.frame.midY)
        }
        capture("Bot 长按菜单")
        items.last?.tap()
        let cancel = visible("取消")
        captureConfirmation("Bot 删除确认", from: trigger, cancel: cancel)
        cancel.tap()
        XCTAssertTrue(row.wait(for: \.isHittable, toEqual: true, timeout: 3))
    }

    func testComposerKeepsFocusAcrossActionChanges() {
        launch()
        visible("chief").tap()
        visible("live-call")
        let input = visible("composer")
        input.tap()
        checkKeyboardEdge(input)
        capture("键盘展开")
        input.typeText("A")
        XCTAssertTrue(visible("send").isEnabled)
        input.typeText("BC")
        XCTAssertEqual(input.value as? String, "ABC")
        input.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 3))
        checkKeyboardEdge(input)
        XCTAssertTrue(visible("live-call").wait(for: \.isHittable, toEqual: true, timeout: 3))
        XCTAssertFalse(element("send").exists)
    }

    func testWorkStreamAndCollapse() {
        launch(extra: ["--ui-work-stream", "--ui-dark"])
        visible("chief").tap()
        visible("send").tap()
        let stream = visible("work-narration-progress")
        let steps = visible("work-steps")
        XCTAssertTrue(steps.isHittable)
        XCTAssertFalse(element("work-step-saved-progress").exists)
        capture("08 工作进度流式出现")
        let tool = visible("work-step-lookup")
        XCTAssertTrue(stream.isHittable)
        XCTAssertEqual(app.buttons.matching(identifier: "work-steps").count, 1)
        XCTAssertLessThan(stream.frame.minY, tool.frame.minY)
        capture("08 进度和工具在同一组")
        steps.tap()
        XCTAssertTrue(tool.waitForNonExistence(timeout: 3))
        XCTAssertFalse(stream.exists)
        capture("08 同步收起文字和工具")
        steps.tap()
        XCTAssertTrue(stream.waitForExistence(timeout: 4))
        XCTAssertTrue(tool.exists)
        let answer = element("reply-saved-result")
        XCTAssertTrue(answer.waitForExistence(timeout: 22))
        XCTAssertTrue(element("working").waitForNonExistence(timeout: 3))
        XCTAssertTrue(steps.label.contains("已工作"))
        XCTAssertTrue(stream.isHittable)
        XCTAssertTrue(answer.isHittable)
        capture("08 进度与正式回答")
    }

    func testLocalStreamFinishesAtTheLatestMessage() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        let send = enterDraft("帮我写一条给小满的提醒。", in: input)
        capture("发送前")
        send.tap()
        let work = visible("working")
        XCTAssertTrue(work.label.contains("0:"), work.label)
        capture("流式回复从首个事件开始计时")
        checkReplyAboveComposer(input)
        capture("流式样例完成")
    }

    private func checkReplyAboveComposer(_ input: XCUIElement) {
        let ending = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", "负责人记下来")).firstMatch
        XCTAssertTrue(ending.waitForExistence(timeout: 25))
        XCTAssertTrue(element("stop").waitForNonExistence(timeout: 3))
        XCTAssertTrue(visible("live-call").isHittable)
        checkKeyboardEdge(input)
        capture("流式回复与键盘边界")
        XCTAssertTrue(ending.isHittable)
        XCTAssertFalse(app.staticTexts["剪贴板图片"].exists)
        XCTAssertLessThan(ending.frame.maxY, input.frame.minY)
    }

    func testReadEarlierMessagesWhileStreaming() {
        launch(extra: ["--ui-history"])
        visible("chief").tap()
        let input = visible("composer")
        enterDraft("请起草一条提醒。", in: input).tap()
        visible("stop")
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.24))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.45, dy: 0.54))
        start.press(forDuration: 0.10, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.12)
        let jump = visible("jump-to-latest")
        print("Latest button \(jump.frame), window centre \(app.frame.midX)")
        XCTAssertEqual(jump.frame.midX, app.frame.midX, accuracy: 2)
        XCTAssertTrue(jump.isHittable)
        XCTAssertLessThan(jump.frame.maxY, input.frame.minY)
        let agenda = visible("reply-agenda")
        let readingY = agenda.frame.minY
        let work = element("working")
        XCTAssertTrue(work.exists)
        XCTAssertLessThanOrEqual(work.frame.maxY, input.frame.minY)
        capture("上翻阅读")
        XCTAssertTrue(element("stop").waitForNonExistence(timeout: 23))
        XCTAssertTrue(jump.isHittable)
        XCTAssertEqual(agenda.frame.minY, readingY, accuracy: 2)
        print("Agenda before and after streaming \(readingY) -> \(agenda.frame.minY)")
        capture("回复完成后保留阅读位置")
        jump.tap()
        XCTAssertTrue(jump.waitForNonExistence(timeout: 4))
        let ending = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "负责人记下来")).firstMatch
        XCTAssertTrue(ending.waitForExistence(timeout: 4))
        XCTAssertTrue(ending.isHittable)
        XCTAssertLessThan(ending.frame.maxY, input.frame.minY)
        capture("回到最新")
    }

    func testStopPartialReplyAndSendAgain() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        enterDraft("先写一条短消息。", in: input).tap()
        visible("stop").tap()
        XCTAssertTrue(app.staticTexts["已停止"].waitForExistence(timeout: 4))
        XCTAssertFalse(element("stop").exists)
        capture("中途停止")
        enterDraft("再写一版。", in: input).tap()
        visible("stop")
        XCTAssertTrue(element("stop").waitForNonExistence(timeout: 23))
        XCTAssertTrue(visible("live-call").isHittable)
        let result = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "负责人记下来"))
        XCTAssertEqual(result.count, 1)
        capture("停止再发")
    }

    func testDraftAfterResumeAndRotation() {
        launch()
        visible("chief").tap()
        let input = visible("composer")
        let draft = "周五下午两点见。"
        let send = enterDraft(draft, in: input)
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertEqual(visible("composer").value as? String, draft)
        if !app.keyboards.firstMatch.exists { input.tap() }
        checkKeyboardEdge(input)
        capture("回到前台")
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        visible("composer")
        XCTAssertTrue(send.isHittable)
        checkKeyboardEdge(input)
        capture("横屏输入")
        XCUIDevice.shared.orientation = .portrait
        XCTAssertEqual(visible("composer").value as? String, draft)
        checkKeyboardEdge(input)
        visible("open-list").tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 4))
        visible("chief").tap()
        XCTAssertEqual(visible("composer").value as? String, draft)
        capture("收键盘后恢复底部")
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        XCTAssertGreaterThan(input.frame.maxY, app.frame.height - 100)
    }

    func testLargeTypeComposerAndSend() {
        launch(extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"])
        visible("chief").tap()
        let input = visible("composer")
        capture("大字对话")
        let send = enterDraft("走查改到下午两点。", in: input)
        capture("大字输入")
        send.tap()
        checkReplyAboveComposer(input)
        capture("大字收发完成")
    }

    func testMixedLanguageAndCode() {
        launch(extra: ["--ui-type"])
        visible("peer-read").tap()
        let input = visible("composer")
        let code = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "open MausBot.xcodeproj")).firstMatch
        let end = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "一起确认下一步")).firstMatch
        XCTAssertTrue(code.waitForExistence(timeout: 4))
        XCTAssertTrue(end.waitForExistence(timeout: 4))
        XCTAssertTrue(end.isHittable)
        XCTAssertLessThanOrEqual(end.frame.maxY, input.frame.minY)
        XCTAssertTrue(visible("reactions-minutes").isHittable)
        capture("中英混排与代码")
        enterDraft("周五 14:00，Studio A 见。", in: input)
        let badge = visible("reactions-minutes")
        capture("混排消息与键盘边界")
        XCTAssertTrue(end.isHittable && badge.isHittable)
        let clearance = input.frame.minY - badge.frame.midY
        print("Last reaction to input \(clearance)")
        XCTAssertGreaterThanOrEqual(clearance, 24)
        capture("中英混排输入")
    }

    func testInteractiveDrawerRoundTrip() {
        launch()
        visible("chief").tap()
        visible("composer")
        let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.035, dy: 0.41))
        let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.82, dy: 0.41))
        start.press(forDuration: 0.08, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
        XCTAssertTrue(visible("chief").isHittable)
        capture("左缘拉回列表")
        end.press(forDuration: 0.08, thenDragTo: start, withVelocity: .slow, thenHoldForDuration: 0.1)
        XCTAssertTrue(visible("composer").isHittable)
        XCTAssertFalse(element("cancel-reference").exists)
    }

    func testSwitchBetweenMarkdownAndSource() {
        launch()
        visible("chief").tap()
        visible("reply-agenda").tap()
        let control = visible("toggle-source-agenda")
        XCTAssertEqual(control.label, "查看原文")
        capture("消息操作")
        control.tap()
        XCTAssertTrue(control.waitForNonExistence(timeout: 3))
        let source = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "## 产品走查")).firstMatch
        XCTAssertTrue(source.waitForExistence(timeout: 3))
        capture("消息原文")
        XCTAssertEqual(source.identifier, "source-agenda")
        source.tap()
        let back = visible("toggle-source-agenda")
        XCTAssertEqual(back.label, "查看排版")
        back.tap()
        XCTAssertTrue(source.waitForNonExistence(timeout: 3))
        visible("reply-agenda")
    }

    func testSlowSwipeOnReplyAndEdgeNavigation() {
        launch(extra: ["--ui-today"])
        visible("chief").tap()
        let title = visible("reply-agenda")
        XCTAssertTrue(title.isHittable)
        let incoming = visible("user-next")
        let before = incoming.frame
        let time = incoming.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
        time.press(forDuration: 0.06, thenDragTo: time.withOffset(CGVector(dx: -152, dy: 0)),
                   withVelocity: .slow, thenHoldForDuration: 0.85)
        XCTAssertFalse(element("cancel-reference").exists)
        XCTAssertEqual(incoming.frame.minX, before.minX, accuracy: 1)
        XCTAssertEqual(incoming.frame.minY, before.minY, accuracy: 1)
        let edge = app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: 18, dy: title.frame.midY))
        edge.press(forDuration: 0.08, thenDragTo: edge.withOffset(CGVector(dx: app.frame.width * 0.72, dy: 0)),
                   withVelocity: .default, thenHoldForDuration: 0.08)
        visible("chief").tap()
        let start = visible("reply-agenda").coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.5))
        XCTAssertFalse(element("cancel-reference").exists)
        start.press(forDuration: 0.07, thenDragTo: start.withOffset(CGVector(dx: 112, dy: 0)),
                    withVelocity: .slow, thenHoldForDuration: 0.13)
        let cancel = visible("cancel-reference")
        checkKeyboardEdge(visible("composer"))
        capture("右滑引用 Bot 回复")
        cancel.tap()
        XCTAssertTrue(cancel.waitForNonExistence(timeout: 3))
    }

    func testChatLinksAndReplyPreview() {
        launch(extra: ["--ui-chat-links", "--ui-dark"])
        visible("chief").tap()
        let link = visible("thread-link-handoff")
        let input = visible("composer")
        let steps = visible("work-steps")
        XCTAssertTrue(steps.label.contains("已工作"))
        capture("01 提及与工作对勾")
        steps.tap()
        let item = visible("work-step-check")
        XCTAssertTrue(item.isHittable)
        let y = link.frame.minY
        link.tap()
        XCTAssertTrue(visible("reply-handoff-out").isHittable)
        XCTAssertTrue(visible("thread-title").label.contains("晚餐与照片"))
        capture("02 协作对话")
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.53))
        edge.press(forDuration: 0.08, thenDragTo: edge.withOffset(CGVector(dx: app.frame.width * 0.75, dy: 0)))
        XCTAssertTrue(link.waitForExistence(timeout: 4))
        XCTAssertTrue(item.isHittable)
        XCTAssertEqual(link.frame.minY, y, accuracy: 3)
        XCTAssertEqual(input.value as? String, "还有明天的早餐")
        steps.tap()
        let reply = visible("reply-dinner")
        let start = reply.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
        start.press(forDuration: 0.1, thenDragTo: start.withOffset(CGVector(dx: 108, dy: 0)))
        let card = visible("reply-preview")
        XCTAssertTrue(card.label.contains("同步更正饮食日志"))
        capture("03 回复原文预览")
        visible("add").tap()
        let expand = app.buttons["展开输入框"].firstMatch
        XCTAssertTrue(expand.waitForExistence(timeout: 3))
        expand.tap()
        XCTAssertTrue(visible("draft-editor").exists)
        XCTAssertTrue(card.isHittable)
        capture("04 展开草稿与回复")
        card.tap()
        XCTAssertTrue(element("draft-editor").waitForNonExistence(timeout: 4))
        XCTAssertTrue(reply.isHittable)
        XCTAssertEqual(input.value as? String, "还有明天的早餐")
        visible("cancel-reference").tap()
        XCTAssertTrue(card.waitForNonExistence(timeout: 3))
    }

    func testReplyAndCancelPreservesText() {
        launch()
        visible("chief").tap()
        let text = visible("user-next")
        let start = text.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.5))
        let end = start.withOffset(CGVector(dx: 95, dy: 0))
        start.press(forDuration: 0.1, thenDragTo: end)
        let cancel = visible("cancel-reference")
        let input = visible("composer")
        enterDraft("Follow up", in: input)
        capture("右滑引用")
        cancel.tap()
        XCTAssertFalse(element("cancel-reference").exists)
        XCTAssertEqual(visible("composer").value as? String, "Follow up")
    }

    func testReactionOnBubbleCorner() {
        launch()
        visible("chief").tap()
        let reaction = visible("reactions-agenda")
        let lastLine = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "放进日历邀请")).firstMatch
        XCTAssertTrue(lastLine.waitForExistence(timeout: 4))
        let corner = reaction.frame
        let text = lastLine.frame
        print("Agenda last line \(text), reaction \(corner)")
        XCTAssertTrue(reaction.isHittable)
        XCTAssertGreaterThanOrEqual(corner.width, 44)
        XCTAssertGreaterThanOrEqual(corner.height, 44)
        XCTAssertGreaterThan(corner.midX, text.maxX)
        XCTAssertEqual(corner.midY, text.maxY + 13, accuracy: 4)
        capture("右下角表情")
        reaction.tap()
        XCTAssertTrue(reaction.waitForNonExistence(timeout: 3))
        XCTAssertFalse(element("react-agenda-👍").exists)
        capture("取消表情")
        visible("reply-agenda").tap()
        visible("react-agenda-❤️").tap()
        XCTAssertTrue(reaction.waitForExistence(timeout: 3))
        XCTAssertTrue(reaction.label.contains("❤️"))
        XCTAssertFalse(element("react-agenda-👍").exists)
        capture("更换表情")
    }

    func testReactionsFollowTheLastAttachment() {
        launch(extra: ["--ui-reactions"])
        visible("chief").tap()
        for (id, name) in [("poster", "花朵.png"), ("document", "走查.pdf"), ("files", "配色.pdf")] {
            let file = app.buttons["打开 " + name].firstMatch
            XCTAssertTrue(file.waitForExistence(timeout: 5))
            let badge = visible("reactions-" + id)
            XCTAssertTrue(badge.isHittable)
            if id == "poster" { XCTAssertLessThan(file.frame.width, file.frame.height) }
            if id == "document" { XCTAssertGreaterThan(badge.frame.width, 44) }
            XCTAssertEqual(badge.frame.maxX, file.frame.maxX + 14, accuracy: 3)
            XCTAssertEqual(badge.frame.midY, file.frame.maxY - 7, accuracy: 3)
        }
        capture("附件的右下角回应")
        let badge = visible("reactions-files")
        badge.tap()
        XCTAssertTrue(badge.waitForNonExistence(timeout: 4))
        XCTAssertTrue(visible("composer").isHittable)
    }

    func testShortMessagesAndMultipleReactions() {
        launch(extra: ["--ui-reactions"])
        visible("peer-read").tap()
        for id in ["short", "many", "long", "link"] {
            let badge = visible("reactions-" + id)
            XCTAssertTrue(badge.isHittable, "Unreachable badge on " + id)
            XCTAssertGreaterThan(badge.frame.minX, 0)
            if id == "short" {
                XCTAssertEqual(badge.frame.midX, app.frame.maxX - 21, accuracy: 3)
            }
            print("\(id) badge \(badge.frame)")
        }
        capture("短消息和多表情")
        visible("reactions-many").tap()
        let choice = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "🎉")).firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: 3))
        capture("选择回应")
        choice.tap()
        XCTAssertTrue(choice.waitForNonExistence(timeout: 3))
        XCTAssertTrue(visible("reactions-many").isHittable)
    }

    func testQueuePreviews() {
        launch(extra: ["--ui-queue", "--ui-files"])
        visible("chief").tap()
        visible("queue-open-draft").tap()
        let image = app.buttons["打开 山间.png"].firstMatch
        XCTAssertTrue(image.waitForExistence(timeout: 5))
        capture("排队中图文和文件")
        image.tap()
        visible("gallery-image")
        visible("close-gallery").tap()
        let document = app.buttons["打开 发布清单.pdf"].firstMatch
        if !document.isHittable { app.swipeUp() }
        document.tap()
        verifySamplePage()
        capture("排队中直接读 PDF")
        visible("close-panel").tap()
        XCTAssertTrue(visible("queue-remove-draft").exists)
        visible("close-panel").tap()
        XCTAssertTrue(visible("queue-open-draft").isEnabled)
        XCTAssertEqual(visible("composer").value as? String, "确认附件")
    }

    func testInspectQueuedMessageAndKeepIt() {
        launch(extra: ["--ui-queue"])
        visible("chief").tap()
        let steer = visible("queue-steer")
        XCTAssertEqual(steer.label, "全部插话")
        let queueFrame = steer.frame
        steer.tap()
        XCTAssertTrue(app.buttons["确认插话"].firstMatch.waitForExistence(timeout: 5))
        let stay = visible("继续排队")
        captureConfirmation("整队插话确认", from: queueFrame, cancel: stay)
        stay.tap()
        let row = visible("queue-open-phone")
        XCTAssertTrue(row.label.contains("手机上看的短版"))
        row.tap()
        let cancel = visible("queue-remove-phone")
        XCTAssertTrue((cancel.value as? String)?.contains("手机上看的短版") == true)
        capture("排队消息全文")
        let removeFrame = cancel.frame
        cancel.tap()
        let keep = visible("继续排队")
        captureConfirmation("移出队列前确认", from: removeFrame, cancel: keep)
        keep.tap()
        visible("close-panel").tap()
        XCTAssertTrue(visible("queue-open-agenda").isEnabled)
        XCTAssertTrue(visible("queue-open-phone").isEnabled)
    }

    func testRoomMentionsAndDraftRestore() {
        launch()
        visible("chief")
        openPeer("team")
        let composer = visible("composer")
        enterDraft("@", in: composer)
        capture("群聊成员建议")
        visible("mention-art").tap()
        let draft = visible("composer").value as? String
        XCTAssertTrue(draft?.hasPrefix("@小绘") == true)
        XCTAssertFalse(element("mention-art").exists)
        visible("open-list").tap()
        openPeer("team")
        let restored = visible("composer")
        XCTAssertEqual(restored.value as? String, draft)
        capture("带头像的整体提及")
        restored.coordinate(withNormalizedOffset: CGVector(dx: 0.88, dy: 0.55)).tap()
        checkKeyboardEdge(restored)
        capture("提及末端光标")
        restored.typeText(XCUIKeyboardKey.delete.rawValue)
        capture("提及移除空格")
        XCTAssertEqual(visible("composer").value as? String, "@小绘")
        restored.typeText(XCUIKeyboardKey.delete.rawValue)
        capture("整体删除提及")
        XCTAssertTrue(element("send").waitForNonExistence(timeout: 3), String(describing: restored.value))
        XCTAssertFalse(element("live-call").exists)
    }

    func testContextBreakdownAndFreshCancel() {
        launch(extra: ["--ui-review"])
        visible("chief").tap()
        visible("context-usage").tap()
        XCTAssertEqual(visible("context-percent").label, "38%")
        XCTAssertTrue(visible("compact-context").isEnabled)
        XCTAssertTrue(visible("fresh-context").isEnabled)
        capture("上下文分段")
        visible("context-breakdown").tap()
        XCTAssertTrue(app.staticTexts["工具调用和结果"].waitForExistence(timeout: 3))
        XCTAssertTrue(app.staticTexts["压缩预留"].exists)
        capture("上下文明细")
        let fresh = visible("fresh-context")
        let trigger = fresh.frame
        fresh.tap()
        let cancel = visible("取消")
        XCTAssertTrue(app.staticTexts["从空白上下文开始？"].exists)
        captureConfirmation("重置确认", from: trigger, cancel: cancel)
        cancel.tap()
        XCTAssertTrue(visible("compact-context").isEnabled)
        visible("close-panel").tap()
        visible("reply-answer")
    }

    func testInputMenuOrderAndModes() {
        launch()
        visible("chief").tap()
        visible("add").tap()
        let labels = ["拍照", "选择图片", "选择文件", "Goal 模式", "Learn 模式", "展开输入框"]
        let first = app.buttons[labels[0]].firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 5))
        var prior = first.frame.midY
        for label in labels.dropFirst() {
            let button = app.buttons[label].firstMatch
            XCTAssertTrue(button.exists)
            XCTAssertGreaterThan(button.frame.midY, prior)
            prior = button.frame.midY
        }
        capture("加号菜单")
        app.buttons["Learn 模式"].tap()
        let input = visible("composer")
        XCTAssertEqual(input.value as? String, "/learn ")
        input.typeText("Review")
        visible("add").tap()
        app.buttons["Goal 模式"].tap()
        XCTAssertEqual(visible("composer").value as? String, "/goal Review")
        visible("add").tap()
        app.buttons["Goal 模式"].tap()
        XCTAssertEqual(visible("composer").value as? String, "Review")
    }

    func testGoalRequiresAnInstruction() {
        launch()
        visible("chief").tap()
        let composer = visible("composer")
        enterDraft("/", in: composer)
        visible("command-goal").tap()
        XCTAssertFalse(visible("send").isEnabled)
        composer.typeText("Check Friday")
        checkKeyboardEdge(composer)
        XCTAssertEqual(composer.value as? String, "/goal Check Friday")
        XCTAssertTrue(visible("send").isEnabled)
        capture("目标模式")
    }

    func testLiveCallControlsAndExit() {
        launch()
        visible("chief").tap()
        for _ in 0..<2 {
            visible("live-call").tap()
            let microphone = visible("call-mute")
            XCTAssertTrue(microphone.wait(for: \.isEnabled, toEqual: true, timeout: 4))
            microphone.tap()
            XCTAssertTrue(microphone.isSelected)
            visible("call-speaker").tap()
            XCTAssertTrue(element("call-speaker").isSelected)
            capture("通话静音与扬声器")
            visible("end-call").tap()
            XCTAssertTrue(visible("composer").isHittable)
        }
        XCTAssertFalse(element("call-mute").exists)
    }

    func testVoiceUnavailableReturnsToDraft() {
        launch(extra: ["--ui-call-unavailable"])
        visible("chief").tap()
        visible("live-call").tap()
        visible("return-chat")
        XCTAssertTrue(app.staticTexts["请先在电脑端的实时通话设置中配置语音服务。"].exists)
        capture("通话未配置")
        visible("return-chat").tap()
        let editor = visible("composer")
        editor.tap()
        editor.typeText("ok")
        XCTAssertTrue(visible("send").isEnabled)
    }

    func testVoicePermissionDenied() {
        launch(extra: ["--ui-call-denied"])
        visible("chief").tap()
        visible("live-call").tap()
        visible("return-chat")
        XCTAssertTrue(app.buttons["打开系统设置"].exists)
        visible("return-chat").tap()
        XCTAssertEqual(app.state, .runningForeground)
    }

    func testDeviceConfirmationAnchor() {
        launch(extra: ["--ui-dark"])
        visible("account").tap()
        checkSegmentWidth("appearance", inset: 31)
        let button = visible("disconnect")
        if !button.isHittable { app.swipeUp() }
        let trigger = button.frame
        XCTAssertGreaterThanOrEqual(trigger.height, 44)
        button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).tap()
        let cancel = visible("取消")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS '未发送消息'")).firstMatch.exists)
        captureConfirmation("06 断开配对确认", from: trigger, cancel: cancel, limit: 185)
        cancel.tap()
        XCTAssertTrue(button.wait(for: \.isHittable, toEqual: true, timeout: 4))
        visible("invite-device").tap()
        checkSegmentWidth("invitation-roles", inset: 22)
        app.buttons["管理员"].firstMatch.tap()
        let issue = visible("issue-invitation")
        let inviteFrame = issue.frame
        issue.tap()
        visible("生成管理员邀请")
        let cancelInvite = visible("取消")
        captureConfirmation("管理员邀请确认", from: inviteFrame, cancel: cancelInvite, limit: 235)
        cancelInvite.tap()
        XCTAssertTrue(visible("issue-invitation").isEnabled)
        XCTAssertFalse(element("offer-code").exists)
    }

    func testDeviceInviteAndPreferences() {
        launch()
        visible("account").tap()
        visible("alerts-on")
        visible("invite-device").tap()
        visible("issue-invitation").tap()
        XCTAssertEqual(visible("offer-code").label, "ABCD-EFGH-JKLM")
        visible("offer-qr")
        capture("一次性连接码与二维码")
        let refresh = visible("issue-invitation")
        if !refresh.isHittable { app.swipeUp() }
        refresh.tap()
        let revoke = visible("revoke-invitation")
        if !revoke.isHittable { app.swipeUp() }
        revoke.tap()
        XCTAssertEqual(visible("invitation-status").label, "邀请已撤销")
        XCTAssertFalse(element("offer-code").exists)
    }

    func testAlertOpensPrimaryOnce() {
        launch(extra: ["--ui-notify"])
        let alert = visible("new-message-alert")
        capture("前台新消息")
        alert.tap()
        visible("composer")
        XCTAssertFalse(element("new-message-alert").waitForExistence(timeout: 4))
    }

    func testAlertToInboxOnly() {
        launch(extra: ["--ui-review", "--ui-secondary"])
        visible("new-message-alert").tap()
        let target = visible("inbox-target")
        XCTAssertFalse(element("composer").exists)
        capture("副对话通知定位到收件箱")
        target.tap()
        visible("reply-bookmarks")
        visible("open-list").tap()
        visible("chief").tap()
        visible("call-voice")
        XCTAssertFalse(element("reply-bookmarks").exists)
    }

    func testOfflineGrace() {
        launch(extra: ["--ui-offline"])
        visible("peer-read")
        let retry = app.buttons["连接中断 · 重试"]
        XCTAssertFalse(retry.waitForExistence(timeout: 5))
        XCTAssertTrue(retry.waitForExistence(timeout: 7))
        capture("持续失败后重试")
    }

    func testConnectionAppearance() {
        launch()
        visible("account").tap()
        let picker = visible("appearance")
        if !picker.isHittable { app.swipeUp() }
        picker.buttons["深色"].tap()
        capture("连接与外观")
        visible("close-panel").tap()
        visible("account").tap()
        XCTAssertTrue(visible("appearance").buttons["深色"].isSelected)
    }

    func testSearchAndReturn() throws {
        launch()
        let inbox = visible("inbox")
        XCTAssertTrue(inbox.isHittable)
        XCTAssertEqual(inbox.value as? String, "未读")
        let search = visible("search")
        XCTAssertEqual(search.frame.height, 44, accuracy: 2)
        capture("工作区")
        try auditControls()
        search.tap()
        visible("filter")
        capture("搜索")
        try auditControls()
        visible("close-panel").tap()
        visible("chief").tap()
        let identity = visible("identity")
        XCTAssertTrue(identity.label.contains("MausBot"))
        XCTAssertEqual(identity.frame.height, 44, accuracy: 2)
        capture("对话")
        try auditControls()
        identity.tap()
        visible("bot-name")
        try auditControls()
        visible("close-panel").tap()
        visible("model").tap()
        XCTAssertTrue(visible("model-claude-sonnet-5-5").isSelected)
        capture("模型")
        try auditControls()
    }

    func testConnectionsPanel() throws {
        launch()
        let inbox = visible("inbox")
        let connections = visible("connections")
        let search = visible("search")
        XCTAssertTrue(connections.isHittable)
        XCTAssertEqual(connections.frame.height, 44, accuracy: 2)
        XCTAssertLessThanOrEqual(inbox.frame.maxX, connections.frame.minX + 2)
        XCTAssertLessThanOrEqual(connections.frame.maxX, search.frame.minX + 2)

        connections.tap()
        checkSegmentWidth("connections-filter", inset: 16)
        XCTAssertEqual(visible("phone-toggle-calendar").value as? String, "1")
        XCTAssertEqual(visible("phone-toggle-alarms").value as? String, "1")
        let locationToggle = visible("phone-toggle-location")
        XCTAssertEqual(locationToggle.value as? String, "0")
        capture("应用与连接 · 全部")
        try auditControls()

        let filter = visible("connections-filter")
        filter.buttons["iPhone"].tap()
        XCTAssertFalse(element("external-app-connector:github").exists)

        let iphoneLocationToggle = visible("phone-toggle-location")
        iphoneLocationToggle.switches.firstMatch.tap()
        let toggledOn = NSPredicate(format: "value == '1'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: toggledOn, evaluatedWith: iphoneLocationToggle)], timeout: 4), .completed)

        let manageAlarms = visible("manage-alarms")
        XCTAssertTrue(manageAlarms.label.contains("2"))
        manageAlarms.tap()
        let morningID = "00000000-0000-0000-0000-000000000730"
        let eveningID = "00000000-0000-0000-0000-000000002230"
        XCTAssertEqual(visible("alarm-toggle-" + morningID).value as? String, "1")
        XCTAssertEqual(visible("alarm-toggle-" + eveningID).value as? String, "0")
        capture("MausBot 闹钟管理")
        try auditControls()

        visible("alarm-delete-" + eveningID).tap()
        XCTAssertFalse(element("alarm-toggle-" + eveningID).exists)
        visible("close-panel").tap()
        XCTAssertTrue(visible("manage-alarms").label.contains("1"))

        app.swipeUp()
        XCTAssertEqual(visible("phone-toggle-photos").value as? String, "0")
        XCTAssertEqual(visible("phone-toggle-shortcuts").value as? String, "0")
        let manageShortcuts = visible("manage-shortcuts")
        XCTAssertTrue(manageShortcuts.label.contains("1"))
        manageShortcuts.tap()
        let shortcutID = "00000000-0000-0000-0000-000000000901"
        XCTAssertEqual(visible("shortcut-toggle-" + shortcutID).value as? String, "1")
        capture("MausBot 快捷指令管理")
        try auditControls()
        visible("add-shortcut").tap()
        XCTAssertTrue(visible("shortcut-name-input").exists)
        try auditControls()
        visible("close-panel").tap()

        visible("connections-filter").buttons["非 iPhone"].tap()
        XCTAssertTrue(app.staticTexts["非 iPhone · 在电脑上管理"].waitForExistence(timeout: 3))
        let github = visible("external-app-connector:github")
        XCTAssertTrue(github.label.contains("GitHub"))
        XCTAssertTrue(github.label.contains("在电脑上管理"))
        XCTAssertTrue(visible("external-app-connector:gmail").label.contains("Gmail"))
        XCTAssertFalse(element("phone-toggle-calendar").exists)
        capture("应用与连接 · 非 iPhone 只读")
        try auditControls()

        filter.buttons["自定义 MCP"].tap()
        XCTAssertTrue(app.staticTexts["自定义 MCP · 在电脑上管理"].waitForExistence(timeout: 3))
        let notesMcp = visible("custom-mcp-notes-mcp")
        XCTAssertTrue(notesMcp.label.contains("notes-mcp"))
        XCTAssertTrue(notesMcp.label.contains("在电脑上管理"))
        XCTAssertTrue((visible("custom-mcp-local-sqlite").value as? String)?.contains("开发搭档") == true)
        XCTAssertFalse(element("external-app-connector:github").exists)
        capture("应用与连接 · 自定义 MCP 只读")
        try auditControls()

        visible("close-panel").tap()
        visible("chief")
    }

    func testLongMarkdownScrollPerformance() {
        launch(extra: ["--ui-long"])
        visible("chief").tap()
        _ = visible("reply-long")
        let options = XCTMeasureOptions()
        options.invocationOptions = [.manuallyStop]
        options.iterationCount = 5
        let upper = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
        let lower = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72))
        measure(metrics: [XCTOSSignpostMetric.scrollingAndDecelerationMetric], options: options) {
            upper.press(forDuration: 0.02, thenDragTo: lower, withVelocity: .fast, thenHoldForDuration: 0)
            Thread.sleep(forTimeInterval: 0.9)
            stopMeasuring()
            lower.press(forDuration: 0.02, thenDragTo: upper, withVelocity: .fast, thenHoldForDuration: 0)
            Thread.sleep(forTimeInterval: 0.7)
        }
    }

    func testLongMarkdownSlicedScrolling() {
        launch(extra: ["--ui-long"])
        visible("chief").tap()
        _ = visible("reply-long")
        let ending = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "提示 12：在执行上线发布与后续观察")).firstMatch
        XCTAssertTrue(ending.waitForExistence(timeout: 6))
        XCTAssertTrue(ending.isHittable)
        capture("长文切片底部")
        ending.tap()
        visible("select-long").tap()
        XCTAssertTrue(visible("selected-passage").exists)
        let citeButton = app.buttons["引用"].firstMatch
        XCTAssertTrue(citeButton.waitForExistence(timeout: 4))
        XCTAssertTrue(citeButton.isEnabled)
        app.buttons["完成"].firstMatch.tap()
        XCTAssertTrue(element("selection-actions").waitForNonExistence(timeout: 4))
        XCTAssertTrue(ending.waitForExistence(timeout: 4))
        ending.tap()
        visible("toggle-source-long").tap()
        let source = visible("source-long")
        source.tap()
        visible("toggle-source-long").tap()
        XCTAssertTrue(element("source-long").waitForNonExistence(timeout: 4))
        let topEdge = visible("identity").frame.maxY
        let bottomEdge = visible("composer").frame.minY
        let upper = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
        let lower = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.78))
        let opening = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "1. 渲染管线与布局基线")).firstMatch
        var sawMiddleTable = false
        var capturedMiddle = false
        for step in 1...25 {
            if opening.exists && opening.frame.minY >= topEdge && opening.frame.maxY <= bottomEdge { break }
            upper.press(forDuration: 0.02, thenDragTo: lower, withVelocity: XCUIGestureVelocity(2800), thenHoldForDuration: 0)
            if step >= 3 && !capturedMiddle && element("table-row-0").exists {
                sawMiddleTable = true
                capturedMiddle = true
                capture("长文切片中部")
            }
        }
        XCTAssertTrue(sawMiddleTable, "Expected table-row-0 in middle of long markdown")
        XCTAssertTrue(opening.waitForExistence(timeout: 4))
        XCTAssertGreaterThanOrEqual(opening.frame.minY, topEdge)
        XCTAssertLessThanOrEqual(opening.frame.maxY, bottomEdge)
        capture("长文切片顶部")
        let origin = app.coordinate(withNormalizedOffset: .zero)
        origin.withOffset(CGVector(dx: 320, dy: opening.frame.maxY + 24)).tap()
        visible("toggle-source-long").tap()
        let topSource = visible("source-long")
        let ask = visible("user-ask")
        XCTAssertLessThan(ask.frame.minY, bottomEdge)
        XCTAssertGreaterThanOrEqual(topSource.frame.minY, topEdge - 40)
        XCTAssertLessThan(topSource.frame.minY, bottomEdge)
        origin.withOffset(CGVector(dx: 320, dy: max(topEdge + 54, topSource.frame.minY + 54))).tap()
        visible("toggle-source-long").tap()
        XCTAssertTrue(element("source-long").waitForNonExistence(timeout: 4))
        XCTAssertTrue(opening.waitForExistence(timeout: 4))
        XCTAssertGreaterThanOrEqual(opening.frame.minY, topEdge)
        XCTAssertLessThanOrEqual(opening.frame.maxY, bottomEdge)
        XCTAssertFalse(ending.exists)
    }

    func testContextSummaryNotice() {
        launch(extra: ["--ui-review"])
        openPeer("read")
        XCTAssertFalse(app.staticTexts["在电脑上查看这条消息"].exists)
        let summaryNotice = visible("context-notice-summary")
        XCTAssertTrue(summaryNotice.label.contains("较早的上下文摘要"))
        XCTAssertGreaterThanOrEqual(summaryNotice.frame.height, 43.5)
        let excerptNotice = visible("context-notice-excerpt")
        XCTAssertTrue(excerptNotice.label.contains("较早的上下文已缩减为近期摘录"))
        XCTAssertGreaterThanOrEqual(excerptNotice.frame.height, 43.5)
        let summaryBody = app.staticTexts["已确认本周学习计划、重点术语表和周五走查安排。"]
        XCTAssertFalse(summaryBody.exists)
        capture("上下文摘要收起")
        summaryNotice.tap()
        XCTAssertTrue(summaryBody.waitForExistence(timeout: 3))
        capture("上下文摘要展开")
        summaryNotice.tap()
        XCTAssertTrue(summaryBody.waitForNonExistence(timeout: 3))
        excerptNotice.tap()
        let excerptBody = app.staticTexts["用户：整理光影与留白的笔记。"]
        XCTAssertTrue(excerptBody.waitForExistence(timeout: 3))
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Historical excerpts in chronological order")).firstMatch.exists)
        capture("上下文摘录展开")
    }
}
