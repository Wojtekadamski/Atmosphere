using System.Globalization;

namespace Atmosphere.Tray;

internal static class Ui
{
    internal static readonly bool Polish = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "pl";
    internal static readonly CultureInfo Culture = CultureInfo.GetCultureInfo(Polish ? "pl-PL" : "en-US");
    internal static string T(string pl,string en) => Polish ? pl : en;
    internal static readonly Color Background = Color.FromArgb(15,23,42);
    internal static readonly Color Panel = Color.FromArgb(30,41,59);
    internal static readonly Color Text = Color.FromArgb(248,250,252);
    internal static readonly Color Muted = Color.FromArgb(186,203,225);
    internal static readonly Color Accent = Color.FromArgb(96,165,250);
    internal static readonly Color Amber = Color.FromArgb(251,191,36);

    internal static Label Label(string text="", float size=10, bool bold=false)
    {
        return new Label { Text=text, ForeColor=Text, BackColor=Color.Transparent,
            Font=new Font("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular), Dock=DockStyle.Fill,
            TextAlign=ContentAlignment.MiddleLeft, AutoEllipsis=true, Margin=new Padding(3) };
    }

    internal static Button Button(string text)
    {
        var b=new Button { Text=text, ForeColor=Text, BackColor=Panel, FlatStyle=FlatStyle.Flat,
            Dock=DockStyle.Fill, Margin=new Padding(3), Cursor=Cursors.Hand };
        b.FlatAppearance.BorderColor=Color.FromArgb(71,85,105);
        b.FlatAppearance.MouseOverBackColor=Color.FromArgb(51,65,85);
        return b;
    }
}
