// Only compiled in the disposable Windows fixture in unity_live.rs.
using System;
using System.Collections;
using System.IO;
using UnityEngine;

public sealed class UltraReplay : MonoBehaviour
{
#if UNITY_EDITOR
    public static void Export()
    {
        var scene = UnityEditor.SceneManagement.EditorSceneManager.NewScene(
            UnityEditor.SceneManagement.NewSceneSetup.EmptyScene);
        var camera = new GameObject("Camera").AddComponent<Camera>();
        camera.transform.position = new Vector3(0, 0, -5);
        camera.clearFlags = CameraClearFlags.SolidColor;
        camera.backgroundColor = Color.blue;
        camera.orthographic = true;
        camera.orthographicSize = 2;
        GameObject.CreatePrimitive(PrimitiveType.Cube).AddComponent<UltraReplay>();
        const string level = "Assets/Course.unity";
        if (!UnityEditor.SceneManagement.EditorSceneManager.SaveScene(scene, level))
            throw new Exception("Could not save fixture.");
        Directory.CreateDirectory("Builds/StudioReplay");
        var build = UnityEditor.BuildPipeline.BuildPlayer(new [] { level },
            "Builds/StudioReplay/Course.exe", UnityEditor.BuildTarget.StandaloneWindows64,
            UnityEditor.BuildOptions.Development);
        if (build.summary.result != UnityEditor.Build.Reporting.BuildResult.Succeeded)
            throw new Exception("Fixture build failed.");
    }
#elif DEVELOPMENT_BUILD && UNITY_STANDALONE
    [Serializable] sealed class Receipt { public string nonce; public int action, miss, retry, again; }
    bool lost;
    void Step(bool retry)
    {
        if (lost && retry) { lost = false; transform.position = Vector3.zero; }
        else if (!lost) { transform.position += Vector3.right; lost = transform.position.x >= 2; }
    }
    void Frame(string path)
    {
        var camera = GameObject.Find("Camera").GetComponent<Camera>();
        var target = RenderTexture.GetTemporary(320, 180, 16);
        camera.targetTexture = target;
        camera.Render();
        var previous = RenderTexture.active;
        RenderTexture.active = target;
        var image = new Texture2D(320, 180, TextureFormat.RGB24, false);
        image.ReadPixels(new Rect(0, 0, 320, 180), 0, 0);
        image.Apply();
        File.WriteAllBytes(path, image.EncodeToPNG());
        Destroy(image);
        camera.targetTexture = null;
        RenderTexture.active = previous;
        RenderTexture.ReleaseTemporary(target);
    }
    IEnumerator Start()
    {
        string dir = Environment.GetEnvironmentVariable("UGDS_REPLAY_DIRECTORY");
        string arg = Array.Find(Environment.GetCommandLineArgs(), a => a.StartsWith("-StudioReplay="));
        if (!Application.isBatchMode || arg == null || string.IsNullOrEmpty(dir)) yield break;
        var receipt = new Receipt { nonce = arg.Substring("-StudioReplay=".Length) };
        yield return null;
        Step(false);
        if (transform.position.x != 1) { Application.Quit(1); yield break; }
        receipt.action = Time.frameCount;
        Frame(Path.Combine(dir, "action.png"));
        yield return null;
        Step(false);
        if (!lost) { Application.Quit(2); yield break; }
        receipt.miss = Time.frameCount;
        Frame(Path.Combine(dir, "miss.png"));
        yield return null;
        Step(true);
        if (lost || transform.position.x != 0) { Application.Quit(3); yield break; }
        receipt.retry = Time.frameCount;
        Frame(Path.Combine(dir, "retry.png"));
        yield return null;
        Step(false);
        if (transform.position.x != 1) { Application.Quit(4); yield break; }
        receipt.again = Time.frameCount;
        File.WriteAllText(Path.Combine(dir, "replay.json"), JsonUtility.ToJson(receipt));
        Application.Quit(0);
    }
#endif
}
