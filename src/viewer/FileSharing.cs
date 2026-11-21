using System;
using System.IO;
using System.Threading.Tasks;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;

sealed class FileSharing : IDisposable {
    [ComImport, Guid("3A3DCD6C-3EAB-43DC-BCDE-45671CE800C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDataTransferManagerInterop {
        [return: MarshalAs(UnmanagedType.IInspectable)]
        object GetForWindow(IntPtr window, ref Guid iid);
        void ShowShareUIForWindow(IntPtr window);
    }

    readonly DataTransferManager manager;
    readonly IDataTransferManagerInterop interop;
    readonly IntPtr owner;
    string selectedPath;
    TaskCompletionSource<bool> pending;

    public FileSharing(IntPtr owner) {
        this.owner = owner;
        interop = (IDataTransferManagerInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(DataTransferManager));
        var iid = new Guid("A5CAEE9B-8708-49D1-8D36-67D25A8DA00C");
        manager = (DataTransferManager)interop.GetForWindow(owner, ref iid);
        manager.DataRequested += OnDataRequested;
    }
    public void Dispose() {
        manager.DataRequested -= OnDataRequested;
        if (pending != null) pending.TrySetResult(false);
    }

    // A successful ShowShareUIForWindow call can precede the actual data request.
    // Confirm that Windows accepted the file before reporting success to the menu.
    public Task<bool> Open(string path) {
        if (pending != null && !pending.Task.IsCompleted) return Task.FromResult(false);
        var attempt = new TaskCompletionSource<bool>();
        pending = attempt;
        selectedPath = path;
        try { interop.ShowShareUIForWindow(owner); }
        catch { attempt.TrySetResult(false); }
        return attempt.Task;
    }

    public void Expire(Task<bool> attempt) {
        if (pending != null && pending.Task == attempt) pending.TrySetResult(false);
    }

    void OnDataRequested(DataTransferManager sender, DataRequestedEventArgs args) {
        var attempt = pending;
        var request = args.Request;
        if (attempt == null || attempt.Task.IsCompleted) {
            request.FailWithDisplayText("Share request expired.");
            return;
        }
        var data = request.Data;
        data.Properties.Title = Path.GetFileName(selectedPath);
        var deferral = request.GetDeferral();
        try {
            var lookup = StorageFile.GetFileFromPathAsync(selectedPath);
            lookup.Completed = (operation, status) => {
                try {
                    if (attempt.Task.IsCompleted) { request.FailWithDisplayText("Share request expired."); return; }
                    data.SetStorageItems(new IStorageItem[]{operation.GetResults()}, true);
                    attempt.TrySetResult(true);
                } catch (Exception) { attempt.TrySetResult(false); }
                finally { deferral.Complete(); }
            };
        } catch (Exception) {
            attempt.TrySetResult(false);
            deferral.Complete();
        }
    }
}
