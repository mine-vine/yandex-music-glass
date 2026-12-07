# Включает размытие фона под окном виджета без серой подложки Windows.
# Запускается из main.js: powershell -File blur.ps1 -Hwnd <дескриптор окна>
# -State 3 - размытие включено, 0 - выключено
param([Int64]$Hwnd, [int]$State = 3)

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WidgetBlur {
  [StructLayout(LayoutKind.Sequential)] struct AccentPolicy { public int State, Flags, Color, Anim; }
  [StructLayout(LayoutKind.Sequential)] struct CompData { public int Attr; public IntPtr Data; public int Size; }
  [DllImport("user32.dll")] static extern int SetWindowCompositionAttribute(IntPtr h, ref CompData d);
  [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int s);

  public static void Apply(IntPtr h, int state) {
    // 0 = ACCENT_DISABLED, 3 = ACCENT_ENABLE_BLURBEHIND: чистое размытие, цвет и прозрачность задаёт CSS
    var accent = new AccentPolicy { State = state };
    int size = Marshal.SizeOf(accent);
    IntPtr p = Marshal.AllocHGlobal(size);
    Marshal.StructureToPtr(accent, p, false);
    var d = new CompData { Attr = 19, Data = p, Size = size };   // 19 = WCA_ACCENT_POLICY
    SetWindowCompositionAttribute(h, ref d);
    Marshal.FreeHGlobal(p);
    // Windows 11: скруглённые углы окна (33 = DWMWA_WINDOW_CORNER_PREFERENCE, 2 = ROUND)
    int round = 2;
    DwmSetWindowAttribute(h, 33, ref round, 4);
  }
}
"@
[WidgetBlur]::Apply([IntPtr]$Hwnd, $State)
