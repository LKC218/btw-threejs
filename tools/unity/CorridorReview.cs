// Runs only in the disposable project prepared by unity-review.py.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEngine;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine.Rendering.Universal;

public static class CorridorReview {
    [Serializable] class View { public string id; public float x, y, z, yaw, pitch; }
    [Serializable] class Views { public string scene; public View[] views; }
    [Serializable] class Surface {
        public string name, path, material, shader;
        public bool active, uv2;
        public int start, vertices, count, light;
        public Vector4 transform;
    }
    [Serializable] class Lamp {
        public Vector3 position, direction;
        public Color color;
        public string mode, shadows, mixedMode;
        public float intensity, range, angle, inner, shadowStrength;
    }
    [Serializable] class SpecularProbe {
        public string texture;
        public Vector3 position, center, size;
        public float intensity, blend;
        public bool box;
    }
    [Serializable] class Report {
        public List<SpecularProbe> probes = new List<SpecularProbe>();
        public List<Lamp> lights = new List<Lamp>();
        public List<Surface> surfaces = new List<Surface>();
        public string[] maps;
    }
    static string Hierarchy(Transform t) {
        return t.parent ? Hierarchy(t.parent) + "/" + t.name : t.name;
    }
    static void Write(BinaryWriter writer, Vector3 v) {
        writer.Write(v.x); writer.Write(v.y); writer.Write(-v.z);
    }
    public static void Export() {
        var args = Environment.GetCommandLineArgs();
        var outDir = args[Array.IndexOf(args, "-reviewDir") + 1];
        var views = JsonUtility.FromJson<Views>(File.ReadAllText(Path.Combine(outDir,"views.json")));
        var scene = EditorSceneManager.OpenScene("Assets/Scenes/" + (views.scene ?? "BTW-3") + ".unity");
        var roots = scene.GetRootGameObjects();
        var report = new Report();
        report.maps = LightmapSettings.lightmaps.Select(l => AssetDatabase.GetAssetPath(l.lightmapColor)).ToArray();
        foreach (var l in roots.SelectMany(r => r.GetComponentsInChildren<Light>())) {
            if (!l.isActiveAndEnabled || l.lightmapBakeType == LightmapBakeType.Baked) continue;
            if (l.type != LightType.Spot && l.type != LightType.Point) continue;
            report.lights.Add(new Lamp {
                mode = l.lightmapBakeType.ToString(), shadows = l.shadows.ToString(),
                shadowStrength = l.shadowStrength, mixedMode = l.bakingOutput.mixedLightingMode.ToString(),
                position = l.transform.position, direction = l.transform.forward,
                color = l.color.linear, intensity = l.intensity, range = l.range,
                angle = l.type == LightType.Spot ? l.spotAngle : 0, inner = l.innerSpotAngle
            });
        }
        if (args.Contains("-lightingReview")) {
            foreach (var p in roots.SelectMany(r => r.GetComponentsInChildren<ReflectionProbe>())) {
                if (!p.isActiveAndEnabled) continue;
                report.probes.Add(new SpecularProbe {
                    texture = AssetDatabase.GetAssetPath(p.bakedTexture), position = p.transform.position,
                    center = p.bounds.center, size = p.bounds.size, intensity = p.intensity,
                    blend = p.blendDistance, box = p.boxProjection
                });
            }
            File.WriteAllText(Path.Combine(outDir,"lighting.json"), JsonUtility.ToJson(report, true));
            return;
        }
        var renderers = roots.SelectMany(r => r.GetComponentsInChildren<MeshRenderer>(true))
            .OrderBy(r => Hierarchy(r.transform), StringComparer.Ordinal);
        using (var writer = new BinaryWriter(File.Create(Path.Combine(outDir, "meshes.bin")))) {
            foreach (var r in renderers) {
                var filter = r.GetComponent<MeshFilter>();
                if (!filter || !filter.sharedMesh) continue;
                var mesh = filter.sharedMesh;
                var mat = r.sharedMaterials;
                var p = mesh.vertices; var normals = mesh.normals;
                var uv = mesh.uv; var uv2 = mesh.uv2;
                var world = r.localToWorldMatrix;
                var inverse = world.inverse.transpose;
                for (int slot = 0; slot < mesh.subMeshCount; slot++) {
                    var m = mat.Length == 0 ? null : mat[Math.Min(slot, mat.Length-1)];
                    var indices = mesh.GetTriangles(slot);
                    var info = new Surface {
                        name = r.name, path = Hierarchy(r.transform),
                        active = r.enabled && r.gameObject.activeInHierarchy,
                        material = m ? AssetDatabase.GetAssetPath(m) : "",
                        shader = m ? m.shader.name : "",
                        start = (int)writer.BaseStream.Position, vertices = p.Length,
                        count = indices.Length, light = r.lightmapIndex,
                        uv2 = uv2.Length == p.Length, transform = r.lightmapScaleOffset
                    };
                    report.surfaces.Add(info);
                    for (int i = 0; i < p.Length; i++) {
                        Write(writer, world.MultiplyPoint3x4(p[i]));
                        Write(writer, normals.Length > i ? inverse.MultiplyVector(normals[i]).normalized : Vector3.up);
                        var a = uv.Length > i ? uv[i] : Vector2.zero;
                        var b = info.uv2 ? uv2[i] : a;
                        writer.Write(a.x); writer.Write(a.y); writer.Write(b.x); writer.Write(b.y);
                    }
                    for (int i = 0; i < indices.Length; i += 3) {
                        writer.Write(indices[i]);
                        writer.Write(indices[i + (world.determinant > 0 ? 2 : 1)]);
                        writer.Write(indices[i + (world.determinant > 0 ? 1 : 2)]);
                    }
                }
            }
        }
        File.WriteAllText(Path.Combine(outDir, "scene.json"), JsonUtility.ToJson(report, true));
        var cameras = roots.SelectMany(r => r.GetComponentsInChildren<Camera>(true)).ToArray();
        foreach (var c in cameras) Debug.Log($"Reference {c.name} {c.transform.position} {c.transform.eulerAngles} {c.fieldOfView} {c.isActiveAndEnabled}");
        var cam = cameras.FirstOrDefault(c => c.isActiveAndEnabled) ?? cameras[0];
        cam.transform.SetParent(null);
        cam.gameObject.SetActive(true);
        cam.enabled = false;
        cam.usePhysicalProperties = false;
        cam.nearClipPlane = 0.035f;
        cam.farClipPlane = 100;
        cam.fieldOfView = 72;
        cam.aspect = 16f/9;
        cam.GetUniversalAdditionalCameraData().renderPostProcessing = true;
        var target = new RenderTexture(1280,720,24,RenderTextureFormat.ARGB32);
        cam.targetTexture = target;
        var image = new Texture2D(1280,720,TextureFormat.RGB24,false);
        var motion = args.Contains("-motionReview");
        var timed = roots.SelectMany(r => r.GetComponentsInChildren<MeshRenderer>())
            .SelectMany(r => r.sharedMaterials).Where(m => m && m.HasProperty("_BtwSeconds")).Distinct().ToList();
        if (motion) {
            foreach (var m in timed) Debug.Log("Timed surface: " + AssetDatabase.GetAssetPath(m));
            if (timed.Count == 0) throw new InvalidOperationException("No timed surfaces");
        }
        foreach (var second in motion ? new [] {0, 1, 3, 5, 10} : new [] {0}) {
          foreach (var m in timed) m.SetFloat("_BtwSeconds", second);
          foreach (var v in views.views) {
            cam.transform.SetPositionAndRotation(new Vector3(v.x,v.y,-v.z),
                Quaternion.Euler(-v.pitch * Mathf.Rad2Deg, v.yaw * Mathf.Rad2Deg, 0));
            cam.Render();
            cam.Render();
            RenderTexture.active = target;
            image.ReadPixels(new Rect(0,0,1280,720),0,0);
            image.Apply();
            File.WriteAllBytes(Path.Combine(outDir, "unity-" + v.id + (motion ? "-" + second : "") + ".png"), image.EncodeToPNG());
          }
            RenderTexture.active = null;
        }
        cam.targetTexture = null;
        target.Release();
        Debug.Log($"Corridor review exported {report.surfaces.Count} surfaces and {report.maps.Length} lightmaps");
    }
}
