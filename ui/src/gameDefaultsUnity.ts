export const unitySettingsSource = String.raw`// Save as UltraGameSettings.cs under Assets and attach once to an active scene object.
// Wire StartGame to your existing start action. Suspend gameplay input on PauseChanged,
// including when a menu is open at time scale zero. Disable FreezeTime for network play.
// Read TextScale and ReducedMotion on Start and PreferencesChanged for custom HUD / FX.
// In a custom input map, bind Cancel to HandleBack. Enable Resizable Window in Player
// Settings if players should also be able to resize a desktop window by dragging it.
using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Events;

[DisallowMultipleComponent]
public sealed class UltraGameSettings : MonoBehaviour
{
    [Serializable] public sealed class PauseEvent : UnityEvent<bool> {}
    public bool ShowMainOnStart = true;
    public bool ShowPauseButton = true;
    public bool FreezeTime = true;
    public UnityEvent StartGame = new UnityEvent();
    public PauseEvent PauseChanged = new PauseEvent();
    public UnityEvent PreferencesChanged = new UnityEvent();
    public static float TextScale { get; private set; } = 1f;
    public static bool ReducedMotion { get; private set; }
    public bool MenuOpen => page != Page.Playing;

    const string Key = "Ultra.GameSettings.v1.";
    const string Pending = Key + "pending";
    const double TrialSeconds = 15;
    enum Page { Playing, Main, Pause, Settings, Confirm }
    Page page, returnPage;
    static UltraGameSettings owner;
    static bool checkedDisplay;
    bool froze, previousVisible, escapeHeld;
    CursorLockMode previousLock;
    float previousTime;
    int backFrame = -1;
    Vector2 scroll;
    GUIStyle title, label, button;
    string[] levels;
    int quality, vsync;
    float volume, scale;
    bool reduced;
    string notice;

    struct Video
    {
        public FullScreenMode mode;
        public Vector2Int size;
        public Video(FullScreenMode m, int w, int h) { mode = m; size = new Vector2Int(w, h); }
        public bool Matches(Video other) => mode == other.mode && size == other.size;
        public void Apply() => Screen.SetResolution(size.x, size.y, mode);
    }
    Video previous, draft, observed;
    readonly List<Vector2Int> sizes = new List<Vector2Int>();
    Resolution[] resolutions;
    double deadline;
    int requestedFrame;
    static bool Windows => Application.platform == RuntimePlatform.WindowsPlayer;
    static bool Desktop => Windows || Application.platform == RuntimePlatform.LinuxPlayer ||
                           Application.platform == RuntimePlatform.OSXPlayer;
    static Video Current => new Video(Screen.fullScreenMode, Screen.width, Screen.height);
    static Vector2Int Monitor => new Vector2Int(Display.main.systemWidth, Display.main.systemHeight);
    static string Dimensions(Vector2Int s) => s.x + " × " + s.y;
    static string ModeName(FullScreenMode m) => m == FullScreenMode.FullScreenWindow ? "Borderless" :
        m == FullScreenMode.ExclusiveFullScreen ? "Exclusive fullscreen" :
        m == FullScreenMode.MaximizedWindow ? "Maximized" : "Windowed";

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
    static void ResetSession() { owner = null; checkedDisplay = false; }

    void OnEnable()
    {
        if (owner && owner != this) { enabled = false; return; }
        owner = this;
        if (Desktop && !checkedDisplay) { checkedDisplay = true; RestoreDisplay(); }
        levels = QualitySettings.names;
        quality = PlayerPrefs.GetInt(Key + "quality", QualitySettings.GetQualityLevel());
        if (quality < 0 || quality >= levels.Length) quality = QualitySettings.GetQualityLevel();
        vsync = Mathf.Clamp(PlayerPrefs.GetInt(Key + "vsync", QualitySettings.vSyncCount), 0, 4);
        volume = Mathf.Clamp01(PlayerPrefs.GetFloat(Key + "volume", AudioListener.volume));
        scale = Mathf.Clamp(PlayerPrefs.GetFloat(Key + "scale", 1f), 0.85f, 1.6f);
        if (float.IsNaN(volume)) volume = AudioListener.volume;
        if (float.IsNaN(scale)) scale = 1f;
        reduced = PlayerPrefs.GetInt(Key + "reduced") == 1;
        ApplyPreferences();
        if (ShowMainOnStart) ShowMainMenu();
    }

    void OnDisable()
    {
        if (owner != this) return;
        if (page == Page.Confirm) Revert();
        CloseMenu();
        owner = null;
    }

    void Enter(Page next)
    {
        bool opening = !MenuOpen;
        page = next;
        scroll = Vector2.zero;
        if (!opening) return;
        previousLock = Cursor.lockState;
        previousVisible = Cursor.visible;
        Cursor.lockState = CursorLockMode.None;
        Cursor.visible = true;
        previousTime = Time.timeScale;
        froze = FreezeTime;
        if (froze) Time.timeScale = 0f;
        PauseChanged.Invoke(true);
    }

    void CloseMenu()
    {
        if (!MenuOpen) return;
        page = Page.Playing;
        if (froze) Time.timeScale = previousTime;
        Cursor.lockState = previousLock;
        Cursor.visible = previousVisible;
        PauseChanged.Invoke(false);
    }

    public void ShowMainMenu()
    {
        if (owner != this) return;
        if (page == Page.Confirm) Revert();
        Enter(Page.Main);
    }
    public void PauseGame() { if (owner == this && !MenuOpen) Enter(Page.Pause); }
    public void ResumeGame() { if (owner == this && page == Page.Pause) CloseMenu(); }
    public void OpenSettings()
    {
        if (owner != this || page == Page.Confirm || page == Page.Settings) return;
        returnPage = page == Page.Main ? Page.Main : Page.Pause;
        quality = QualitySettings.GetQualityLevel();
        vsync = QualitySettings.vSyncCount;
        volume = AudioListener.volume;
        scale = TextScale;
        reduced = ReducedMotion;
        if (Desktop) RefreshDisplay();
        Enter(Page.Settings);
    }

    public void HandleBack()
    {
        if (owner != this || backFrame == Time.frameCount) return;
        backFrame = Time.frameCount;
        switch (page)
        {
            case Page.Playing: PauseGame(); break;
            case Page.Pause: ResumeGame(); break;
            case Page.Settings: Enter(returnPage); break;
            case Page.Confirm: Revert(); break;
        }
    }

    void Update()
    {
        if (page == Page.Confirm && Time.realtimeSinceStartupAsDouble >= deadline) Revert();
        if (page == Page.Settings && Desktop && !observed.Matches(Current)) RefreshDisplay();
    }

    void OnApplicationFocus(bool focused)
    {
        if (focused) return;
        escapeHeld = false;
        if (page == Page.Confirm) Revert();
    }

    static Video SafeWindow()
    {
        var bounds = Monitor;
        return new Video(FullScreenMode.Windowed,
            Mathf.Clamp(bounds.x - 80, 320, 1280), Mathf.Clamp(bounds.y - 100, 200, 720));
    }

    void RestoreDisplay()
    {
        bool interrupted = PlayerPrefs.HasKey(Pending);
        bool confirmed = PlayerPrefs.HasKey(Key + "mode");
        if (!interrupted && !confirmed) return;
        var saved = new Video((FullScreenMode)PlayerPrefs.GetInt(Key + "mode"),
            PlayerPrefs.GetInt(Key + "width"), PlayerPrefs.GetInt(Key + "height"));
        var bounds = Monitor;
        bool valid = confirmed && saved.size.x > 0 && saved.size.y > 0 &&
            saved.size.x <= bounds.x && saved.size.y <= bounds.y &&
            (saved.mode == FullScreenMode.Windowed || saved.mode == FullScreenMode.FullScreenWindow ||
             (Windows && saved.mode == FullScreenMode.ExclusiveFullScreen &&
              Array.Exists(Screen.resolutions, r => r.width == saved.size.x && r.height == saved.size.y)));
        if (valid)
        {
            if (!saved.Matches(Current)) saved.Apply();
            if (!interrupted) return;
            notice = "Display test interrupted. Restored your last confirmed display.";
        }
        else
        {
            SafeWindow().Apply();
            PlayerPrefs.DeleteKey(Key + "mode");
            PlayerPrefs.DeleteKey(Key + "width");
            PlayerPrefs.DeleteKey(Key + "height");
            notice = confirmed ? "Saved display unavailable. Switched to a safe window." :
                "Display test interrupted before confirmation. Switched to a safe window.";
        }
        PlayerPrefs.DeleteKey(Pending);
        PlayerPrefs.Save();
    }

    void RefreshDisplay()
    {
        observed = draft = Current;
        resolutions = Screen.resolutions;
        PopulateSizes();
    }

    void PopulateSizes()
    {
        sizes.Clear();
        var bounds = Monitor;
        bool exclusive = draft.mode == FullScreenMode.ExclusiveFullScreen;
        if (!exclusive)
        {
            sizes.Add(SafeWindow().size);
            if (!sizes.Contains(bounds) && bounds.x > 0 && bounds.y > 0) sizes.Add(bounds);
            if (!sizes.Contains(draft.size)) sizes.Add(draft.size);
        }
        foreach (var r in resolutions)
        {
            var size = new Vector2Int(r.width, r.height);
            if (r.width >= 640 && r.height >= 360 && r.width <= bounds.x &&
                r.height <= bounds.y && !sizes.Contains(size)) sizes.Add(size);
        }
        if (exclusive && sizes.Count == 0)
        {
            draft = SafeWindow();
            sizes.Add(draft.size);
        }
        sizes.Sort((a, b) => a.x == b.x ? a.y.CompareTo(b.y) : a.x.CompareTo(b.x));
        if (sizes.Count > 0 && !sizes.Contains(draft.size)) draft.size = sizes[sizes.Count - 1];
    }

    void CycleMode()
    {
        if (draft.mode == FullScreenMode.Windowed) draft.mode = FullScreenMode.FullScreenWindow;
        else if (draft.mode == FullScreenMode.FullScreenWindow && Windows && resolutions.Length > 0)
            draft.mode = FullScreenMode.ExclusiveFullScreen;
        else draft.mode = FullScreenMode.Windowed;
        PopulateSizes();
    }

    void ApplyPreferences()
    {
        if (quality >= 0 && quality < levels.Length && QualitySettings.GetQualityLevel() != quality)
            QualitySettings.SetQualityLevel(quality, true);
        if (Desktop || Application.isEditor) QualitySettings.vSyncCount = vsync;
        AudioListener.volume = volume;
        TextScale = scale;
        ReducedMotion = reduced;
        PreferencesChanged.Invoke();
    }

    void Save()
    {
        PlayerPrefs.SetInt(Key + "quality", quality);
        PlayerPrefs.SetInt(Key + "vsync", vsync);
        PlayerPrefs.SetFloat(Key + "volume", volume);
        PlayerPrefs.SetFloat(Key + "scale", scale);
        PlayerPrefs.SetInt(Key + "reduced", reduced ? 1 : 0);
        PlayerPrefs.Save();
        ApplyPreferences();
        if (owner != this || page != Page.Settings) return;
        notice = "Preferences saved.";
        if (!Desktop || draft.Matches(Current)) { Enter(returnPage); return; }

        previous = Current;
        PlayerPrefs.SetInt(Pending, 1);
        PlayerPrefs.Save();
        requestedFrame = Time.frameCount;
        deadline = Time.realtimeSinceStartupAsDouble + TrialSeconds;
        Enter(Page.Confirm);
        draft.Apply();
    }

    void Keep()
    {
        if (Time.realtimeSinceStartupAsDouble >= deadline) { Revert(); return; }
        var actual = Current;
        PlayerPrefs.SetInt(Key + "mode", (int)actual.mode);
        PlayerPrefs.SetInt(Key + "width", actual.size.x);
        PlayerPrefs.SetInt(Key + "height", actual.size.y);
        PlayerPrefs.DeleteKey(Pending);
        PlayerPrefs.Save();
        notice = "Display and preferences saved.";
        Enter(returnPage);
    }

    void Revert()
    {
        previous.Apply();
        PlayerPrefs.DeleteKey(Pending);
        PlayerPrefs.Save();
        notice = "Previous display restored. Other preferences saved.";
        Enter(returnPage);
    }

    void DrawOptions()
    {
        if (Desktop)
        {
            if (GUILayout.Button("Display · " + ModeName(draft.mode), button)) CycleMode();
            if (sizes.Count > 0)
            {
                int index = sizes.IndexOf(draft.size);
                GUILayout.BeginHorizontal();
                if (GUILayout.Button("−", button, GUILayout.Width(button.fixedHeight))) index--;
                GUILayout.Label(Dimensions(draft.size), label);
                if (GUILayout.Button("+", button, GUILayout.Width(button.fixedHeight))) index++;
                GUILayout.EndHorizontal();
                draft.size = sizes[(index + sizes.Count) % sizes.Count];
            }
        }
        else GUILayout.Label(Application.isEditor ? "Display controls are available in desktop builds." :
            "The platform controls the display mode.", label);
        if (quality >= 0 && quality < levels.Length && GUILayout.Button("Quality · " + levels[quality], button))
            quality = (quality + 1) % levels.Length;
        if ((Desktop || Application.isEditor) &&
            GUILayout.Button("VSync · " + (vsync == 0 ? "Off" : "On ×" + vsync), button))
            vsync = vsync == 0 ? 1 : 0;
        GUILayout.Label("Master volume · " + Mathf.RoundToInt(volume * 100) + "%", label);
        volume = GUILayout.HorizontalSlider(volume, 0f, 1f);
        GUILayout.Label("Text size · " + Mathf.RoundToInt(scale * 100) + "%", label);
        scale = GUILayout.HorizontalSlider(scale, 0.85f, 1.6f);
        if (GUILayout.Button("Reduced motion · " + (reduced ? "On" : "Off"), button)) reduced = !reduced;
        if (Desktop && !draft.Matches(Current))
            GUILayout.Label("Save preferences and preview the display for 15 seconds.", label);
        if (GUILayout.Button("Apply", button)) { Save(); GUIUtility.ExitGUI(); }
        if (GUILayout.Button("Cancel", button)) { Enter(returnPage); GUIUtility.ExitGUI(); }
    }

    void OnGUI()
    {
        var e = Event.current;
        if (e.keyCode == KeyCode.Escape)
        {
            if (e.type == EventType.KeyUp) escapeHeld = false;
            if (e.type == EventType.KeyDown)
            {
                if (!escapeHeld) HandleBack();
                escapeHeld = true;
                e.Use();
                GUIUtility.ExitGUI();
            }
        }
        var safe = Screen.safeArea;
        if (safe.width < 1 || safe.height < 1) return;
        safe.y = Screen.height - safe.yMax;
        float unit = Mathf.Clamp(Mathf.Min(safe.width / 960f, safe.height / 680f), 0.85f, 2f);
        int font = Mathf.RoundToInt(18 * unit * TextScale);
        if (button == null || button.fontSize != font)
        {
            button = new GUIStyle(GUI.skin.button) { fontSize = font, fixedHeight = font * 2.6f, wordWrap = true };
            title = new GUIStyle(GUI.skin.label) { fontSize = font * 3 / 2, alignment = TextAnchor.MiddleCenter,
                fontStyle = FontStyle.Bold, wordWrap = true };
            label = new GUIStyle(GUI.skin.label) { fontSize = font, alignment = TextAnchor.MiddleCenter, wordWrap = true };
        }
        if (!MenuOpen)
        {
            float w = Mathf.Min(safe.width, font * 6);
            if (ShowPauseButton && GUI.Button(new Rect(safe.xMax - w, safe.y, w, button.fixedHeight), "Pause", button))
                PauseGame();
            return;
        }
        float width = Mathf.Min(safe.width, 530f * unit * TextScale);
        float height = Mathf.Min(safe.height, font * (page == Page.Settings ? 36 : 20));
        var panel = new Rect(safe.center.x - width / 2, safe.center.y - height / 2, width, height);
        GUILayout.BeginArea(panel, GUI.skin.box);
        scroll = GUILayout.BeginScrollView(scroll);
        GUILayout.Label(page == Page.Main ? Application.productName : page == Page.Pause ? "Paused" :
            page == Page.Confirm ? "Keep this display?" : "Settings", title);
        if (page == Page.Settings) DrawOptions();
        else if (page == Page.Confirm)
        {
            GUILayout.Label(ModeName(Current.mode) + " · " + Dimensions(Current.size), label);
            int seconds = Mathf.Max(0, Mathf.CeilToInt((float)(deadline - Time.realtimeSinceStartupAsDouble)));
            GUILayout.Label("Reverting display in " + seconds + " s", label);
            if (Time.frameCount > requestedFrame && GUILayout.Button("Keep", button))
            { Keep(); GUIUtility.ExitGUI(); }
            if (GUILayout.Button("Revert", button)) { Revert(); GUIUtility.ExitGUI(); }
        }
        else
        {
            if (GUILayout.Button(page == Page.Main ? "Start" : "Resume", button))
            {
                bool start = page == Page.Main;
                CloseMenu();
                if (start) StartGame.Invoke();
                GUIUtility.ExitGUI();
            }
            if (GUILayout.Button("Settings", button)) { OpenSettings(); GUIUtility.ExitGUI(); }
            if (Desktop && GUILayout.Button("Quit", button)) Application.Quit();
            if (!string.IsNullOrEmpty(notice)) GUILayout.Label(notice, label);
        }
        GUILayout.EndScrollView();
        GUILayout.EndArea();
    }
}
`;
