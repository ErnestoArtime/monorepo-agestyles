import unittest
from metrics import startup, total_pss_kib, frames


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

    def test_invalid_counters(self):
        with self.assertRaises(ValueError):
            frames("Total frames rendered: 1\nJanky frames: 2 (200%)\n")


if __name__ == "__main__":
    unittest.main()
