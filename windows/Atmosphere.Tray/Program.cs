using Atmosphere.Core;

namespace Atmosphere.Tray;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        if(args.Contains("--smoke-test",StringComparer.Ordinal))
            return SmokeTest();

        using var singleton=new Mutex(true,@"Local\Atmosphere.Tray",out bool created);
        if(!created)
        {
            MessageBox.Show(Ui.T("Atmosphere już działa. Poszukaj ikony obok zegara.",
                "Atmosphere is already running. Look for its icon near the clock."),"Atmosphere",
                MessageBoxButtons.OK,MessageBoxIcon.Information);
            return 0;
        }
        try
        {
            using var tray=new TrayContext();
            Application.Run(tray);
            return 0;
        }
        finally { singleton.ReleaseMutex(); }
    }

    // CI can exercise real GDI icons, WinForms controls and binding without opening a
    // window, reading local settings, connecting to the API or touching startup.
    private static int SmokeTest()
    {
        try
        {
            foreach(var value in new[]{"—","0°","-12°","123°","-148°"})
                foreach(bool stale in new[]{false,true})
                {
                    using var icon=TrayIconFactory.Create(value,stale);
                    if(icon.Width!=32||icon.Height!=32||icon.Handle==IntPtr.Zero)return 2;
                }
            using var popup=new PopupForm();
            var city=new City("Wrocław","Dolnośląskie","Polska",51.11,17.03);
            var valid=DateTimeOffset.UtcNow.AddMinutes(-10);
            var snapshot=new ForecastSnapshot(valid,DateTimeOffset.UtcNow,"Europe/Warsaw",0,0,0,0,
                new ForecastHour[]{new(valid.AddHours(1),5,61,40,25)});
            popup.Render(new AppSettings(city),snapshot,DateTimeOffset.UtcNow,false,false,null);
            popup.Render(new AppSettings(city),snapshot,DateTimeOffset.UtcNow.AddHours(2),false,true,null);
            popup.Render(new AppSettings(),null,DateTimeOffset.UtcNow,false,false,null);
            return 0;
        }
        catch {return 1;}
    }
}
