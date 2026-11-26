// DashboardStore.cs – JSON file persistence for custom dashboards
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;

using Pulswerk.Core;

namespace Pulswerk.Storage
{
    /// <summary>
    /// Loads and saves user-created dashboard definitions from a JSON file.
    /// Thread-safe; keeps an in-memory cache and flushes on every mutation.
    /// </summary>
    public sealed class DashboardStore
    {
        private readonly string _filePath;
        private readonly object _lock = new();
        private List<DashboardDefinition> _dashboards = new();
        private List<string> _categoryOrder = new();

        private static readonly JsonSerializerOptions _jsonOpts = new()
        {
            WriteIndented = true,
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
        };

        public DashboardStore(string dataDir)
        {
            if (!Directory.Exists(dataDir)) Directory.CreateDirectory(dataDir);
            _filePath = Path.Combine(dataDir, "dashboards.json");
            Load();
            Log.Info($"[DashboardStore] Loaded {_dashboards.Count} dashboard(s) from {_filePath}");
        }

        // ── Read ─────────────────────────────────────────────────────────────

        public List<DashboardDefinition> GetAll()
        {
            lock (_lock)
            {
                var catIndex = new Dictionary<string, int>(StringComparer.Ordinal);
                for (int i = 0; i < _categoryOrder.Count; i++)
                {
                    catIndex[_categoryOrder[i]] = i;
                }

                // Assign order for any named categories not yet in _categoryOrder in appearance order
                int nextIdx = _categoryOrder.Count;
                foreach (var d in _dashboards)
                {
                    var cat = NormalizeCategory(d.Category);
                    if (cat != null && !catIndex.ContainsKey(cat))
                    {
                        catIndex[cat] = nextIdx++;
                    }
                }

                return _dashboards
                    .Select((d, idx) => (Dash: d, OriginalIdx: idx))
                    .OrderBy(x =>
                    {
                        var cat = NormalizeCategory(x.Dash.Category);
                        return cat != null ? catIndex[cat] : int.MaxValue;
                    })
                    .ThenBy(x => x.Dash.SortOrder)
                    .ThenBy(x => x.OriginalIdx)
                    .Select(x => x.Dash)
                    .ToList();
            }
        }

        public List<string> GetCategoryOrder()
        {
            lock (_lock) return _categoryOrder.ToList();
        }

        public DashboardDefinition? GetById(string id)
        {
            lock (_lock) return _dashboards.FirstOrDefault(d => d.Id == id);
        }

        // ── Write ────────────────────────────────────────────────────────────

        public DashboardDefinition Create(string name, string description = "", string? category = null)
        {
            var normalizedCat = NormalizeCategory(category);

            lock (_lock)
            {
                var sameCat = _dashboards.Where(d => NormalizeCategory(d.Category) == normalizedCat).ToList();
                int nextOrder = sameCat.Count > 0 ? sameCat.Max(d => d.SortOrder) + 1 : 0;

                var dash = new DashboardDefinition
                {
                    Id = Guid.NewGuid().ToString("N")[..12],
                    Name = name,
                    Description = description,
                    Category = normalizedCat,
                    SortOrder = nextOrder,
                    CreatedAt = DateTime.UtcNow.ToString("o"),
                    UpdatedAt = DateTime.UtcNow.ToString("o"),
                    Timewindow = new TimewindowConfig(),
                    Widgets = new List<WidgetDefinition>()
                };

                _dashboards.Add(dash);
                if (normalizedCat != null && !_categoryOrder.Contains(normalizedCat))
                {
                    _categoryOrder.Add(normalizedCat);
                }
                Persist();
                return dash;
            }
        }

        public bool Save(DashboardDefinition dash)
        {
            lock (_lock)
            {
                var idx = _dashboards.FindIndex(d => d.Id == dash.Id);
                if (idx < 0) return false;

                var existing = _dashboards[idx];
                var oldCat = NormalizeCategory(existing.Category);
                var newCat = NormalizeCategory(dash.Category);
                dash.Category = newCat;

                // If moved to a different category and sortOrder wasn't explicitly changed, append to end of new category
                if (oldCat != newCat && dash.SortOrder == existing.SortOrder)
                {
                    var sameCat = _dashboards.Where(d => d.Id != dash.Id && NormalizeCategory(d.Category) == newCat).ToList();
                    dash.SortOrder = sameCat.Count > 0 ? sameCat.Max(d => d.SortOrder) + 1 : 0;
                }

                dash.UpdatedAt = DateTime.UtcNow.ToString("o");
                _dashboards[idx] = dash;
                if (newCat != null && !_categoryOrder.Contains(newCat))
                {
                    _categoryOrder.Add(newCat);
                }
                PruneUnusedCategories();
                Persist();
            }
            return true;
        }

        public void Reorder(List<(string Id, string? Category, int SortOrder)> items, List<string>? categoryOrder = null)
        {
            lock (_lock)
            {
                var byId = _dashboards.ToDictionary(d => d.Id, StringComparer.Ordinal);
                foreach (var (id, category, sortOrder) in items)
                {
                    if (byId.TryGetValue(id, out var dash))
                    {
                        dash.Category = NormalizeCategory(category);
                        dash.SortOrder = sortOrder;
                    }
                }

                if (categoryOrder != null)
                {
                    _categoryOrder = categoryOrder
                        .Select(NormalizeCategory)
                        .Where(c => c != null)
                        .Cast<string>()
                        .Distinct(StringComparer.Ordinal)
                        .ToList();
                }

                foreach (var d in _dashboards)
                {
                    var cat = NormalizeCategory(d.Category);
                    if (cat != null && !_categoryOrder.Contains(cat))
                    {
                        _categoryOrder.Add(cat);
                    }
                }

                PruneUnusedCategories();
                Persist();
            }
        }

        public bool RenameCategory(string oldCategory, string newCategory)
        {
            var oldNorm = NormalizeCategory(oldCategory);
            if (oldNorm == null) return false;
            var newNorm = NormalizeCategory(newCategory);

            lock (_lock)
            {
                bool changed = false;
                foreach (var d in _dashboards)
                {
                    if (NormalizeCategory(d.Category) == oldNorm)
                    {
                        d.Category = newNorm;
                        changed = true;
                    }
                }

                if (!changed) return false;

                int idx = _categoryOrder.IndexOf(oldNorm);
                if (idx >= 0)
                {
                    if (newNorm == null)
                    {
                        _categoryOrder.RemoveAt(idx);
                    }
                    else if (_categoryOrder.Contains(newNorm))
                    {
                        _categoryOrder.RemoveAt(idx);
                    }
                    else
                    {
                        _categoryOrder[idx] = newNorm;
                    }
                }
                else if (newNorm != null && !_categoryOrder.Contains(newNorm))
                {
                    _categoryOrder.Add(newNorm);
                }

                PruneUnusedCategories();
                Persist();
                return true;
            }
        }

        public bool Delete(string id)
        {
            lock (_lock)
            {
                int removed = _dashboards.RemoveAll(d => d.Id == id);
                if (removed == 0) return false;
                PruneUnusedCategories();
                Persist();
            }
            return true;
        }

        private static string? NormalizeCategory(string? category)
        {
            var trimmed = category?.Trim();
            return string.IsNullOrEmpty(trimmed) ? null : trimmed;
        }

        private void PruneUnusedCategories()
        {
            var used = new HashSet<string>(
                _dashboards.Select(d => NormalizeCategory(d.Category)).Where(c => c != null)!,
                StringComparer.Ordinal);
            _categoryOrder.RemoveAll(c => !used.Contains(c));
        }

        // ── Persistence ──────────────────────────────────────────────────────

        private void Load()
        {
            if (!File.Exists(_filePath))
            {
                _dashboards = new List<DashboardDefinition>();
                _categoryOrder = new List<string>();
                return;
            }

            try
            {
                var json = File.ReadAllText(_filePath);
                var wrapper = JsonSerializer.Deserialize<DashboardFileWrapper>(json, _jsonOpts);
                _dashboards = wrapper?.Dashboards ?? new List<DashboardDefinition>();
                _categoryOrder = wrapper?.CategoryOrder ?? new List<string>();
            }
            catch (Exception ex)
            {
                Log.Error($"[DashboardStore] Failed to load {_filePath}: {ex.Message}");
                _dashboards = new List<DashboardDefinition>();
                _categoryOrder = new List<string>();
            }
        }

        private void Persist()
        {
            try
            {
                var wrapper = new DashboardFileWrapper
                {
                    Dashboards = _dashboards,
                    CategoryOrder = _categoryOrder.Count > 0 ? _categoryOrder : null
                };
                var json = JsonSerializer.Serialize(wrapper, _jsonOpts);
                File.WriteAllText(_filePath, json);
            }
            catch (Exception ex)
            {
                Log.Error($"[DashboardStore] Failed to save {_filePath}: {ex.Message}");
            }
        }

        // ── File wrapper ─────────────────────────────────────────────────────

        private class DashboardFileWrapper
        {
            [JsonPropertyName("dashboards")]
            public List<DashboardDefinition> Dashboards { get; set; } = new();

            [JsonPropertyName("categoryOrder")]
            public List<string>? CategoryOrder { get; set; }
        }
    }

    // ── Data model ───────────────────────────────────────────────────────────

    public class DashboardDefinition
    {
        [JsonPropertyName("id")] public string Id { get; set; } = "";
        [JsonPropertyName("name")] public string Name { get; set; } = "";
        [JsonPropertyName("description")] public string Description { get; set; } = "";
        [JsonPropertyName("category")] public string? Category { get; set; }
        [JsonPropertyName("sortOrder")] public int SortOrder { get; set; }
        [JsonPropertyName("createdAt")] public string CreatedAt { get; set; } = "";
        [JsonPropertyName("updatedAt")] public string UpdatedAt { get; set; } = "";

        [JsonPropertyName("timewindow")]
        public TimewindowConfig Timewindow { get; set; } = new();

        [JsonPropertyName("widgets")]
        public List<WidgetDefinition> Widgets { get; set; } = new();
    }

    public class TimewindowConfig
    {
        /// <summary>"realtime" or "history"</summary>
        [JsonPropertyName("mode")] public string Mode { get; set; } = "realtime";

        /// <summary>Rolling window duration in ms (e.g. 3600000 = 1 hour). Used in realtime mode.</summary>
        [JsonPropertyName("realtimeMs")] public long RealtimeMs { get; set; } = 3600000;

        /// <summary>Fixed start timestamp in ms (epoch). Used in history mode.</summary>
        [JsonPropertyName("historyFrom")] public long? HistoryFrom { get; set; }

        /// <summary>Fixed end timestamp in ms (epoch). Used in history mode.</summary>
        [JsonPropertyName("historyTo")] public long? HistoryTo { get; set; }
    }

    public class WidgetDefinition
    {
        [JsonPropertyName("id")] public string Id { get; set; } = "";
        [JsonPropertyName("type")] public string Type { get; set; } = ""; // "timeseries" | "latest-values" | "single-value"
        [JsonPropertyName("title")] public string Title { get; set; } = "";

        // gridstack position
        [JsonPropertyName("x")] public int X { get; set; }
        [JsonPropertyName("y")] public int Y { get; set; }
        [JsonPropertyName("w")] public int W { get; set; } = 6;
        [JsonPropertyName("h")] public int H { get; set; } = 4;

        /// <summary>Flexible per-widget-type configuration stored as raw JSON.</summary>
        [JsonPropertyName("config")]
        public JsonElement? Config { get; set; }
    }
}
