// WASAPI loopback recorder: records what the default playback device plays into a float WAV.
// No third-party code. Used to measure the left/right level of the Lens chime in the preview.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Diagnostics;

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorCom { }

[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
  [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}

[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}

[Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient {
  [PreserveSig] int Initialize(int shareMode, int streamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr format, IntPtr sessionGuid);
  [PreserveSig] int GetBufferSize(out uint frames);
  [PreserveSig] int GetStreamLatency(out long latency);
  [PreserveSig] int GetCurrentPadding(out uint padding);
  [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
  [PreserveSig] int GetMixFormat(out IntPtr format);
  [PreserveSig] int GetDevicePeriod(out long def, out long min);
  [PreserveSig] int Start();
  [PreserveSig] int Stop();
  [PreserveSig] int Reset();
  [PreserveSig] int SetEventHandle(IntPtr handle);
  [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
}

[Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient {
  [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePos, out ulong qpcPos);
  [PreserveSig] int ReleaseBuffer(uint frames);
  [PreserveSig] int GetNextPacketSize(out uint frames);
}

public static class LoopbackRecorder {
  static void Check(int hr, string what) { if (hr < 0) throw new Exception(what + " failed: 0x" + hr.ToString("X8")); }

  // Records `seconds` of the default render device. Silent stretches (no packets) are written as zeros,
  // so the file's timeline equals wall-clock time. Returns a one-line summary.
  public static string Record(string path, double seconds) {
    IMMDeviceEnumerator en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
    IMMDevice dev;
    Check(en.GetDefaultAudioEndpoint(0, 0, out dev), "GetDefaultAudioEndpoint");
    Guid iidClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
    object o;
    Check(dev.Activate(ref iidClient, 23, IntPtr.Zero, out o), "Activate");
    IAudioClient client = (IAudioClient)o;
    IntPtr fmt;
    Check(client.GetMixFormat(out fmt), "GetMixFormat");
    int tag = (ushort)Marshal.ReadInt16(fmt, 0);
    int channels = (ushort)Marshal.ReadInt16(fmt, 2);
    int rate = Marshal.ReadInt32(fmt, 4);
    int blockAlign = (ushort)Marshal.ReadInt16(fmt, 12);
    int bits = (ushort)Marshal.ReadInt16(fmt, 14);
    bool isFloat = tag == 3;
    if (tag == 0xFFFE) {
      // WAVEFORMATEXTENSIBLE: SubFormat GUID starts at offset 24; first DWORD 3 = IEEE float, 1 = PCM
      isFloat = Marshal.ReadInt32(fmt, 24) == 3;
    }
    Check(client.Initialize(0, 0x00020000, 10000000L, 0, fmt, IntPtr.Zero), "Initialize(loopback)");
    Guid iidCap = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
    object c;
    Check(client.GetService(ref iidCap, out c), "GetService");
    IAudioCaptureClient cap = (IAudioCaptureClient)c;

    long totalFrames = 0;
    long written = 0;
    using (FileStream fs = new FileStream(path, FileMode.Create))
    using (BinaryWriter w = new BinaryWriter(fs)) {
      // 44-byte header, sizes patched at the end. Output is always 32-bit float.
      w.Write(new char[] { 'R', 'I', 'F', 'F' }); w.Write(0); w.Write(new char[] { 'W', 'A', 'V', 'E' });
      w.Write(new char[] { 'f', 'm', 't', ' ' }); w.Write(16); w.Write((short)3); w.Write((short)channels);
      w.Write(rate); w.Write(rate * channels * 4); w.Write((short)(channels * 4)); w.Write((short)32);
      w.Write(new char[] { 'd', 'a', 't', 'a' }); w.Write(0);
      Check(client.Start(), "Start");
      Stopwatch sw = Stopwatch.StartNew();
      byte[] buf = new byte[0];
      while (sw.Elapsed.TotalSeconds < seconds) {
        Thread.Sleep(8);
        uint next;
        Check(cap.GetNextPacketSize(out next), "GetNextPacketSize");
        while (next > 0) {
          IntPtr data; uint frames; uint flags; ulong dp; ulong qp;
          Check(cap.GetBuffer(out data, out frames, out flags, out dp, out qp), "GetBuffer");
          int nSamples = (int)frames * channels;
          bool silent = (flags & 2) != 0;
          if (isFloat && bits == 32) {
            int bytes = nSamples * 4;
            if (buf.Length < bytes) buf = new byte[bytes];
            if (silent) Array.Clear(buf, 0, bytes); else Marshal.Copy(data, buf, 0, bytes);
            w.Write(buf, 0, bytes);
          } else if (!isFloat && bits == 16) {
            for (int i = 0; i < nSamples; i++) {
              short s = silent ? (short)0 : Marshal.ReadInt16(data, i * 2);
              w.Write(s / 32768f);
            }
          } else {
            throw new Exception("unsupported mix format: tag " + tag + " bits " + bits);
          }
          written += frames;
          Check(cap.ReleaseBuffer(frames), "ReleaseBuffer");
          Check(cap.GetNextPacketSize(out next), "GetNextPacketSize");
        }
        // Loopback sends no packets while nothing plays: pad with zeros to keep wall-clock time.
        long due = (long)(sw.Elapsed.TotalSeconds * rate);
        long have = written + totalFrames;
        if (due - have > rate / 20) {
          long pad = due - have - rate / 50;
          byte[] z = new byte[4 * channels * 1024];
          long left = pad;
          while (left > 0) { int n = (int)Math.Min(left, 1024); w.Write(z, 0, n * 4 * channels); left -= n; }
          totalFrames += pad;
        }
      }
      client.Stop();
      long frameCount = written + totalFrames;
      long dataBytes = frameCount * channels * 4;
      fs.Seek(4, SeekOrigin.Begin); w.Write((int)(36 + dataBytes));
      fs.Seek(40, SeekOrigin.Begin); w.Write((int)dataBytes);
      Marshal.FreeCoTaskMem(fmt);
      return "recorded " + (frameCount / (double)rate).ToString("F2") + " s, " + rate + " Hz, " + channels + " ch, captured frames " + written + ", padded frames " + totalFrames + " -> " + path;
    }
  }
}
