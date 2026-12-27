using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;

namespace Atmosphere.Tray;

internal static class TrayIconFactory
{
    [DllImport("user32.dll", SetLastError=true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyIcon(IntPtr handle);

    // High-contrast opaque center badge stays readable on dark and light taskbars.
    // Use a larger source icon, letting Windows scale it to the monitor DPI.
    internal static Icon Create(string text,bool stale)
    {
        using var bitmap=new Bitmap(32,32,System.Drawing.Imaging.PixelFormat.Format32bppArgb);
        using var graphics=Graphics.FromImage(bitmap);
        graphics.Clear(Color.Transparent);
        graphics.SmoothingMode=SmoothingMode.AntiAlias;
        graphics.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
        using var badge=new GraphicsPath();
        badge.AddArc(1,1,8,8,180,90);
        badge.AddArc(23,1,8,8,270,90);
        badge.AddArc(23,23,8,8,0,90);
        badge.AddArc(1,23,8,8,90,90);
        badge.CloseFigure();
        using var background=new SolidBrush(stale?Color.FromArgb(120,72,5):Color.FromArgb(20,45,103));
        graphics.FillPath(background,badge);
        // Keep all significant digits visible; the full units and stale label are in the tooltip.
        if (text.Length>3 && text.EndsWith('°')) text=text[..^1];
        using var format=new StringFormat(StringFormat.GenericTypographic)
        { Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center,FormatFlags=StringFormatFlags.NoWrap };
        float size=24;
        while (size>10)
        {
            using var trial=new Font("Segoe UI",size,FontStyle.Bold,GraphicsUnit.Pixel);
            if (graphics.MeasureString(text,trial,PointF.Empty,StringFormat.GenericTypographic).Width<=28) break;
            size--;
        }
        using var font=new Font("Segoe UI",size,FontStyle.Bold,GraphicsUnit.Pixel);
        using var foreground=new SolidBrush(Color.White);
        graphics.DrawString(text,font,foreground,new RectangleF(1,0,30,31),format);
        IntPtr handle=bitmap.GetHicon();
        try { using var borrowed=Icon.FromHandle(handle); return (Icon)borrowed.Clone(); }
        finally { DestroyIcon(handle); }
    }
}
