# MYTHIC V2 P0 evidence

The first commit on the branch imports the 296,100-byte viewer from the supplied ZIP without byte changes. The later changes are scoped to the existing viewer and its regression harness.

## Baseline findings and fixes

| Finding | P0 change |
| --- | --- |
| A `STATUS?` received after a newer temperature or alarm packet could overwrite it with an older value. | Sample the five status fields at simulated TX. |
| A delayed door edge could overwrite the door state from a newer status snapshot. | Keep the newer observed state and still log both door messages with phone receipt timestamps. |
| Door and alarm events waiting for TX could surface after a quick reconnect. | Bind each event to the link session in which it originated. |
| Reset reused trace IDs across runs, leaving old cockpit text and alert toasts or suppressing a repeated alert. | Refresh the cockpit's renderer caches and cancel its old toast timers on state replacement. |
| The 0.5× speed option disappeared from the selector after choosing it. | Use the same numeric option value for the selector and scenario state. |
| At 360 px the right side of the header extended past the viewport. Command Center buttons also overlapped at narrow widths. | Wrap the compact brand and space the affected controls. |
| The Quick actions launcher was hidden on mobile and the guide left keyboard focus on the opening control. | Add a touch launcher under Sections, expose the filtered selection to assistive technology and manage focus for the guide. |

The command center, protocol lab and phone dashboard identify the displayed signals as simulated.

## Browser regression run

```powershell
$env:MYTHIC_BROWSER_CHANNEL = 'msedge'
npm ci
npm test
```

All 26 tests passed in 58.9 seconds with Node.js 24.18.0, Playwright 1.62.1 and local Edge. The suite opened the file offline and checked zero browser errors and zero external requests per test. Coverage includes Gate 0, F01–F12 from the blueprint, the fixes listed above, and viewport and touch checks. See the [test output](browser-test-run.txt).

Seven focused checks failed on the unchanged ZIP import and passed on the final branch. This subset tests the status race, delayed door and alarm messages, stale reset trace, 0.5× selector and 360 px overflow. Set `MYTHIC_HTML` to an extracted copy of the original HTML and run this subset to reproduce the baseline. See the [baseline assertion output](baseline-test-run.txt).

```powershell
npm test -- --grep 'STATUS overlaps|door edge across|delayed alarm|old door edges|clears old cockpit|identical logical ordering|Layout 360.*Screenshot'
```

A separate half-speed Edge reproduction delivered `TEMP:34.0` at 2645 ms, `ALARM:1` at 2745 ms and the conceptual status at 2762.5 ms on both files. The imported phone reverted to 26 °C and a clear alarm. The final phone kept 34 °C and an active alarm, consistent with the board.

## Screenshots

Captured offline in headless Microsoft Edge with reduced motion for consistent framing.

| View | Imported baseline | P0 candidate |
| --- | --- | --- |
| 1440 × 900 landing | [Before](before/desktop-landing.png) | [After](after/desktop-landing.png) |
| 1440 × 900 Command Center | [Before](before/desktop-command-center.png) | [After](after/desktop-command-center.png) |
| 390 × 844 landing | [Before](before/mobile-landing.png) | [After](after/mobile-landing.png) |
| 390 × 844 Command Center | [Before](before/mobile-command-center.png) | [After](after/mobile-command-center.png) |
| 390 × 844 phone dashboard | [Before](before/mobile-mobile-dashboard.png) | [After](after/mobile-mobile-dashboard.png) |

## Layout, accessibility and performance

The final viewer fit 1440 × 900, 1366 × 768, 390 × 844 and 360 × 740 without document overflow or clipped or overlapping Command Center controls. Both touch viewports could open the palette and operate the door. Keyboard checks covered entering the pin explorer, the palette's visible focus and active option, and the guided tour's focus and Escape behavior. Reduced-motion captures retained the device state and controls.

Measured in offline headless Edge 157.0.4341.60 on Windows with an Intel Core i7-1355U. The renderer used default motion with no CPU throttling for these samples. Each FPS value is the mean of three consecutive two-second `requestAnimationFrame` windows after launching the full scenario. Heap is the highest sampled used V8 heap, in MiB.

| View | Baseline mean FPS | P0 mean FPS | Baseline sampled heap | P0 sampled heap |
| --- | ---: | ---: | ---: | ---: |
| 1440 × 900 | 57.67 | 57.33 | 2.01 | 2.03 |
| 390 × 844 touch emulation | 57.50 | 59.50 | 2.04 | 2.04 |

These short samples describe this environment. See the [baseline measurements](before/visual-performance.json) and [P0 measurements](after/visual-performance.json) for frame timing, layout and browser observations.

## Verification limits

Browser coverage applies to the offline model. Physical Bluetooth, firmware, sensors and mains integration remain unverified. Mobile results use Edge's desktop touch emulation. Accessibility coverage is limited to the keyboard, focus, simulated touch and reduced-motion paths exercised here.
