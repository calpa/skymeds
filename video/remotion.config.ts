import { Config } from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
// 8 GB 記憶體的 Mac mini：並行度固定 1，只開一個瀏覽器。2 的時候會長出 4 個 headless Chrome，
// 2026-12-02 20:27 把記憶體榨乾，整台機器 watchdog timeout 重開機
Config.setConcurrency(1);
