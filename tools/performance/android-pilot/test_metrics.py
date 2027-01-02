import unittest
from metrics import startup, total_pss_kib, frames, frame_shape


class Tests(unittest.TestCase):
    def test_startup(self):
        self.assertEqual(startup("Status: ok\nLaunchState: COLD\nTotalTime: 342\nWaitTime: 351\n"), {
            "total_time_ms": 342, "wait_time_ms": 351, "launch_state": "COLD",
        })

    def test_missing_startup_fields(self):
        for s in ("Status: error\nTotalTime: 1\nWaitTime: 2\n", "Status: ok\nTotalTime: 1\n"):
            with self.assertRaises(ValueError):
                startup(s)

    def test_pss(self):
        self.assertEqual(total_pss_kib("TOTAL   0 00\n TOTAL PSS: 110000 TOTAL RSS: 222000"), 110000)
        with self.assertRaises(ValueError):
            total_pss_kib(" TOTAL 1234\n")

    def test_frames(self):
        row = "0,100000000,110000000\n"
        data = (
            "Total frames rendered: 24\nJanky frames: 2 (8.33%)\n"
            "---PROFILEDATA---\nFlags,IntendedVsync,FrameCompleted\n"
            + row * 21
            + "1,100000000,150000000\n0,0,150000000\n0,100000000,9223372036854775807\n"
            "---PROFILEDATA---\n"
        )
        f = frames(data)
        self.assertEqual(f["profile_count"], 21)
        self.assertEqual(f["profile_p50_ms"], 10)
        self.assertEqual(f["profile_p95_ms"], 10)
        self.assertEqual(f["janky_frames"], 2)
        small = frames("Total frames rendered: 1\nJanky frames: 0 (0%)\n"
                       "---PROFILEDATA---\nFlags,IntendedVsync,FrameCompleted\n"+row+"---PROFILEDATA---\n")
        self.assertIsNone(small["profile_p95_ms"])

    def test_android16_global_and_window_summaries(self):
        # Source-shaped from AOSP android16-release:
        # ThreadedRenderer.handleDumpGfxInfo → dumpGlobalProfileInfo; then
        # WindowManagerGlobal.dumpGfxInfo prints marker and CanvasContext.dumpFrames.
        data = (
            "** Graphics info for pid 123 [fixture] **\n"
            "Stats since: 1000ns\nTotal frames rendered: 200\nJanky frames: 12 (6.00%)\n"
            "Janky frames (legacy): 20 (10.00%)\nPipeline=Skia\n"
            "Profile data in ms:\n"
            "Window: fixture\nStats since: 1000ns\nTotal frames rendered: 160\nJanky frames: 10 (6.25%)\n"
            "---PROFILEDATA---\nFlags,FrameTimelineVsyncId,IntendedVsync,Vsync,FrameCompleted,\n"
            "0,4,100000000,100000000,110000000,\n---PROFILEDATA---\n"
            "Window: popup\nTotal frames rendered: 40\nJanky frames: 2 (5.00%)\n"
            "---PROFILEDATA---\nFlags,IntendedVsync,FrameCompleted,\n"
            "0,200000000,225000000,\n---PROFILEDATA---\n"
        )
        r = frames(data)
        self.assertEqual(r["total_rendered"], 200)
        self.assertEqual(r["janky_frames"], 12)
        self.assertEqual(r["profile_ms"], [10.0, 25.0])
        self.assertEqual(r["summary_scope"], "process-global")
        shape = frame_shape(data)
        self.assertEqual(shape["total_fields_all"], 3)
        self.assertEqual(shape["total_fields_process"], 1)
        self.assertEqual(shape["profile_markers"], 4)
        self.assertTrue(all(x["required_columns"] for x in shape["profile_tables"]))
        self.assertNotIn("popup", str(shape))

    def test_malformed_and_multiple_processes(self):
        prefix = "Total frames rendered: 1\nJanky frames: 0 (0%)\n"
        for data in [
            prefix + prefix,
            "** Graphics info for pid 1 [fixture] **\n" + prefix
            + "** Graphics info for pid 2 [fixture] **\n" + prefix,
            prefix + "---PROFILEDATA---\nFlags,IntendedVsync,FrameCompleted\n0,3,5\n",
            prefix + "---PROFILEDATA---\nFlags,Other,FrameCompleted\n0,3,5\n---PROFILEDATA---\n",
            prefix + "---PROFILEDATA---\nFlags,IntendedVsync,FrameCompleted\n0,not-a-number,5\n---PROFILEDATA---\n",
        ]:
            with self.assertRaises(ValueError):
                frames(data)

    def test_invalid_counters(self):
        with self.assertRaises(ValueError):
            frames("Total frames rendered: 1\nJanky frames: 2 (200%)\n")


if __name__ == "__main__":
    unittest.main()
