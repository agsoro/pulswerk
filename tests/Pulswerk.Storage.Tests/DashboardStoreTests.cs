using System;
using System.Collections.Generic;
using Pulswerk.Core;
using Pulswerk.Storage;
using Xunit;

namespace Connector.Tests
{
    /// <summary>
    /// Tests for the DashboardStore (JSON file-based dashboard persistence).
    /// </summary>
    public class DashboardStoreTests : IDisposable
    {
        private readonly string _tempDir;
        private readonly DashboardStore _store;

        public DashboardStoreTests()
        {
            _tempDir = System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"dash_test_{Guid.NewGuid():N}");
            System.IO.Directory.CreateDirectory(_tempDir);
            _store = new DashboardStore(_tempDir);
        }

        public void Dispose()
        {
            try { System.IO.Directory.Delete(_tempDir, true); } catch { }
        }

        [Fact]
        public void GetAll_EmptyInitially()
        {
            var all = _store.GetAll();
            Assert.Empty(all);
        }

        [Fact]
        public void Create_ReturnsDashboard()
        {
            var dash = _store.Create("Test Dashboard", "A description");

            Assert.NotNull(dash);
            Assert.Equal("Test Dashboard", dash.Name);
            Assert.Equal("A description", dash.Description);
            Assert.NotNull(dash.Id);
            Assert.NotEmpty(dash.Id);
        }

        [Fact]
        public void Create_PersistsToDisk()
        {
            _store.Create("Dashboard 1", "Desc 1");

            // Create a new store instance pointing at the same dir
            var store2 = new DashboardStore(_tempDir);
            var all = store2.GetAll();

            Assert.Single(all);
            Assert.Equal("Dashboard 1", all[0].Name);
        }

        [Fact]
        public void GetById_ExistingDashboard()
        {
            var created = _store.Create("My Dash", "");

            var fetched = _store.GetById(created.Id);

            Assert.NotNull(fetched);
            Assert.Equal(created.Id, fetched!.Id);
            Assert.Equal("My Dash", fetched.Name);
        }

        [Fact]
        public void GetById_NonExistent_ReturnsNull()
        {
            var result = _store.GetById("nonexistent");
            Assert.Null(result);
        }

        [Fact]
        public void Save_UpdatesDashboard()
        {
            var dash = _store.Create("Original", "");
            dash.Name = "Updated";

            bool ok = _store.Save(dash);

            Assert.True(ok);
            var fetched = _store.GetById(dash.Id);
            Assert.Equal("Updated", fetched!.Name);
        }

        [Fact]
        public void Delete_RemovesDashboard()
        {
            var dash = _store.Create("To Delete", "");

            bool ok = _store.Delete(dash.Id);

            Assert.True(ok);
            Assert.Empty(_store.GetAll());
        }

        [Fact]
        public void Delete_NonExistent_ReturnsFalse()
        {
            bool ok = _store.Delete("nonexistent");
            Assert.False(ok);
        }

        [Fact]
        public void MultipleCreate_AllPersisted()
        {
            _store.Create("Dash 1", "");
            _store.Create("Dash 2", "");
            _store.Create("Dash 3", "");

            Assert.Equal(3, _store.GetAll().Count);
        }

        [Fact]
        public void Create_WithCategory_AssignsCategoryAndSequentialSortOrder()
        {
            var d1 = _store.Create("Energie", "", "Subheader1");
            var d2 = _store.Create("Solar", "", "Subheader1");
            var d3 = _store.Create("Lüftung", "", "Subheader2");

            Assert.Equal("Subheader1", d1.Category);
            Assert.Equal(0, d1.SortOrder);
            Assert.Equal("Subheader1", d2.Category);
            Assert.Equal(1, d2.SortOrder);
            Assert.Equal("Subheader2", d3.Category);
            Assert.Equal(0, d3.SortOrder);

            var store2 = new DashboardStore(_tempDir);
            var all = store2.GetAll();
            Assert.Equal(new[] { "Energie", "Solar", "Lüftung" }, all.ConvertAll(d => d.Name));
        }

        [Fact]
        public void Reorder_SortsWithinCategoryAndReordersCategories()
        {
            var d1 = _store.Create("A", "", "Cat1");
            var d2 = _store.Create("B", "", "Cat1");
            var d3 = _store.Create("C", "", "Cat2");
            var d4 = _store.Create("D", "", null);

            _store.Reorder(
                new List<(string Id, string? Category, int SortOrder)>
                {
                    (d2.Id, "Cat1", 0),
                    (d1.Id, "Cat1", 1),
                    (d3.Id, "Cat2", 0),
                    (d4.Id, "Cat2", 1),
                },
                new List<string> { "Cat2", "Cat1" }
            );

            var store2 = new DashboardStore(_tempDir);
            var all = store2.GetAll();
            Assert.Equal(new[] { "C", "D", "B", "A" }, all.ConvertAll(d => d.Name));
            Assert.Equal(new[] { "Cat2", "Cat1" }, store2.GetCategoryOrder());
        }

        [Fact]
        public void RenameCategory_UpdatesDashboardsAndPreservesCategoryOrder()
        {
            _store.Create("A", "", "OldCat");
            _store.Create("B", "", "OtherCat");

            bool ok = _store.RenameCategory("OldCat", "NewCat");

            Assert.True(ok);
            var store2 = new DashboardStore(_tempDir);
            Assert.Equal(new[] { "NewCat", "OtherCat" }, store2.GetCategoryOrder());
            Assert.Equal("NewCat", store2.GetAll()[0].Category);
        }
    }
}
