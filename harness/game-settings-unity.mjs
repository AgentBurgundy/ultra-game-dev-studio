import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {unitySettingsSource as source} from '../ui/src/gameDefaultsUnity.ts';

test('Unity starter is a runtime component with menu controls and an adaptable layout', () => {
  assert.match(source, /public sealed class UltraGameSettings : MonoBehaviour/);
  assert.doesNotMatch(source, /UnityEditor|UnityEngine\.InputSystem|SceneManager|\.LoadScene\(/);
  for (const token of ['StartGame.Invoke()', 'PauseChanged.Invoke(', 'PreferencesChanged.Invoke()',
    'Screen.safeArea', 'GUILayout.BeginScrollView', 'KeyCode.Escape', 'HandleBack()',
    'OpenSettings()', 'PauseGame()', '"Keep"', '"Revert"', '"Cancel"', '"Settings"'])
    assert.ok(source.includes(token), token);
});

test('Unity writes the crash marker before switching, saves the actual mode only on Keep', () => {
  const save = source.slice(source.indexOf('void Save()'), source.indexOf('void Keep()'));
  assert.match(save, /SetInt\(Pending, 1\);\s+PlayerPrefs\.Save\(\);[\s\S]*draft\.Apply\(\);/);
  assert.doesNotMatch(save, /SetInt\(Key \+ "mode"/);
  assert.match(source, /void Keep\(\)[\s\S]*?var actual = Current;[\s\S]*?SetInt\(Key \+ "mode", \(int\)actual\.mode\)/);
});

// Run the exported C# control logic without launching an editor or a player. Supply
// only the engine state it reads and writes. Drawing and actual monitor behavior
// require a separate player check. PowerShell 7 includes a C# compiler.
test('Unity menu state, timeout while paused, rollback, restart and unsupported devices', t => {
  const controls = source.slice(0, source.indexOf('    void DrawOptions()'));
  const run = spawnSync('pwsh', ['-NoLogo', '-NonInteractive', '-NoProfile', '-Command',
    "$ErrorActionPreference = 'Stop'; Add-Type -TypeDefinition ([Console]::In.ReadToEnd()) -IgnoreWarnings; [UltraGameSettings]::Verify()"
  ], {input: controls + checks + engine, encoding: 'utf8', timeout: 25000});
  if (run.error?.code === 'ENOENT') return t.skip('PowerShell 7 unavailable');
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr + run.stdout);
});

const checks = String.raw`    static void Check(bool ok, string context) { if (!ok) throw new Exception(context); }
    public static void Verify()
    {
        ResetSession();
        var game = new UltraGameSettings();
        game.OnEnable();
        Check(game.page == Page.Main && Time.timeScale == 0, "main menu freezes");
        game.OpenSettings();
        Check(game.sizes.Count == 2, "duplicate refresh rates collapsed");
        game.CycleMode();
        game.volume = 0.35f;
        game.quality = 1;
        game.vsync = 0;
        game.scale = 1.5f;
        game.reduced = true;
        game.Save();
        Check(game.page == Page.Confirm && PlayerPrefs.HasKey(Pending), "trial started");
        Time.realtimeSinceStartupAsDouble = 14.9;
        game.Update();
        Check(game.page == Page.Confirm, "early timeout");
        Time.realtimeSinceStartupAsDouble = 15;
        game.Update();
        Check(game.page == Page.Main && Current.mode == FullScreenMode.Windowed, "timeout");
        Check(AudioListener.volume == 0.35f && QualitySettings.GetQualityLevel() == 1 &&
            QualitySettings.vSyncCount == 0 && TextScale == 1.5f && ReducedMotion, "other preferences");
        game.CloseMenu();
        Check(Time.timeScale == 0.4f && !Cursor.visible, "restore original time and cursor");
        game.HandleBack();
        game.OpenSettings();
        game.CycleMode();
        game.Save();
        game.Keep();
        Check(game.page == Page.Pause && !PlayerPrefs.HasKey(Pending), "keep from pause");
        game.ResumeGame();
        game.OpenSettings();
        game.CycleMode();
        game.Save();
        Check(Current.mode == FullScreenMode.ExclusiveFullScreen, "Windows exclusive");
        game.OnDisable();
        Check(Current.mode == FullScreenMode.FullScreenWindow && !PlayerPrefs.HasKey(Pending), "disable rollback");

        var confirmed = Current;
        Screen.SetResolution(1920, 1080, FullScreenMode.ExclusiveFullScreen);
        PlayerPrefs.SetInt(Pending, 1);
        ResetSession();
        game = new UltraGameSettings();
        game.OnEnable();
        Check(Current.Matches(confirmed) && !PlayerPrefs.HasKey(Pending) &&
            PlayerPrefs.HasKey(Key + "mode"), "restart restores confirmed display after interrupted trial");
        game.OnDisable();

        Display.main.systemWidth = 1024;
        Display.main.systemHeight = 768;
        ResetSession();
        game = new UltraGameSettings();
        game.OnEnable();
        Check(Current.Matches(SafeWindow()) && !PlayerPrefs.HasKey(Key + "mode") &&
            !string.IsNullOrEmpty(game.notice), "missing display falls back with notice");
        game.OnDisable();

        Screen.SetResolution(1024, 768, FullScreenMode.FullScreenWindow);
        PlayerPrefs.SetInt(Pending, 1);
        ResetSession();
        game = new UltraGameSettings();
        game.OnEnable();
        Check(Current.Matches(SafeWindow()) && !PlayerPrefs.HasKey(Pending) &&
            !PlayerPrefs.HasKey(Key + "mode") && !string.IsNullOrEmpty(game.notice),
            "interrupted first trial falls back with notice");
        game.OnDisable();
        Application.platform = RuntimePlatform.Android;
        game.OnEnable();
        game.OpenSettings();
        game.Save();
        Check(game.page == Page.Main && !PlayerPrefs.HasKey(Pending), "no mobile display change");
    }
}
`;

const engine = String.raw`
namespace UnityEngine.Events {
    public class UnityEvent { public void Invoke() {} }
    public class UnityEvent<T> { public void Invoke(T x) {} }
}
namespace UnityEngine {
    public class MonoBehaviour { public bool enabled; public static implicit operator bool(MonoBehaviour x) => x != null; }
    class DisallowMultipleComponent : Attribute {}
    enum RuntimeInitializeLoadType { SubsystemRegistration }
    class RuntimeInitializeOnLoadMethod : Attribute { public RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType x) {} }
    enum FullScreenMode { ExclusiveFullScreen, FullScreenWindow, MaximizedWindow, Windowed }
    enum RuntimePlatform { WindowsPlayer, LinuxPlayer, OSXPlayer, Android }
    class Application { public static RuntimePlatform platform = RuntimePlatform.WindowsPlayer; public static bool isEditor => false; }
    class Display { public static Display main = new Display(); public int systemWidth = 1920, systemHeight = 1080; }
    struct Resolution { public int width, height; }
    class Screen {
        public static FullScreenMode fullScreenMode = FullScreenMode.Windowed;
        public static int width = 1280, height = 720;
        public static Resolution[] resolutions = {new Resolution {width=1920, height=1080},new Resolution {width=1920, height=1080}};
        public static void SetResolution(int w,int h,FullScreenMode m) { width = w; height = h; fullScreenMode = m; }
    }
    class Time { public static float timeScale = 0.4f; public static int frameCount = 1; public static double realtimeSinceStartupAsDouble; }
    class Vector2 { public static Vector2 zero => new Vector2(); }
    record struct Vector2Int(int x, int y);
    class GUIStyle {}
    enum CursorLockMode { Locked, None }
    class Cursor { public static CursorLockMode lockState; public static bool visible; }
    class QualitySettings {
        public static string[] names = {"Low","High"};
        static int quality;
        public static int vSyncCount = 1;
        public static int GetQualityLevel() => quality;
        public static void SetQualityLevel(int value,bool apply) { quality = value; vSyncCount = 1; }
    }
    class AudioListener { public static float volume = 1f; }
    class Mathf {
        public static int Clamp(int v, int min, int max) => Math.Clamp(v,min,max);
        public static float Clamp(float v, float min, float max) => Math.Clamp(v,min,max);
        public static float Clamp01(float v) => Clamp(v,0,1);
    }
    class PlayerPrefs {
        static Dictionary<string,object> data = new Dictionary<string,object>();
        public static void SetInt(string k,int v) => data[k] = v;
        public static void SetFloat(string k,float v) => data[k] = v;
        public static float GetFloat(string k,float d) => HasKey(k) ? (float)data[k] : d;
        public static int GetInt(string k,int d = 0) => HasKey(k) ? (int)data[k] : d;
        public static bool HasKey(string k) => data.ContainsKey(k);
        public static void DeleteKey(string k) => data.Remove(k);
        public static void Save() {}
    }
}
`;
