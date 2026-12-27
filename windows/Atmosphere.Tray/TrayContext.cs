using Atmosphere.Core;
using System.Diagnostics;
using System.Text.Json;

namespace Atmosphere.Tray;

internal sealed class TrayContext : ApplicationContext
{
    private readonly SettingsStore _store=new();
    private readonly WeatherApi _api=new();
    private readonly NotifyIcon _tray=new();
    private readonly PopupForm _popup=new();
    private readonly ContextMenuStrip _menu=new();
    private readonly System.Windows.Forms.Timer _timer=new() { Interval=60_000 };
    private readonly System.Windows.Forms.Timer _first=new() { Interval=100 };
    private readonly Dictionary<string,DateTimeOffset> _attempts=new(StringComparer.Ordinal);
    private readonly ToolStripMenuItem _celsius;
    private readonly ToolStripMenuItem _fahrenheit;
    private readonly ToolStripMenuItem _kmh;
    private readonly ToolStripMenuItem _mph;
    private readonly ToolStripMenuItem _startup;
    private AppSettings _settings;
    private ForecastSnapshot? _snapshot;
    private CancellationTokenSource? _activeRequest;
    private Icon? _icon;
    private string? _iconKey;
    private string? _notice;
    private bool _fetching,_failed,_pending,_disposing,_disposed,_choosing;

    internal TrayContext()
    {
        _settings=_store.Load();
        _snapshot=_store.LoadForecast(_settings.City);
        if(_settings.City is not null && _snapshot is not null)_attempts[_settings.City.Key]=_snapshot.FetchedAt;
        _menu.Items.Add(Ui.T("Prognoza","Forecast"),null,(_,_)=>TogglePopup());
        _menu.Items.Add(Ui.T("Odśwież","Refresh"),null,async (_,_)=>await RefreshAsync(true));
        _menu.Items.Add(Ui.T("Zmień miasto","Choose city"),null,(_,_)=>ChooseCity());
        var units=new ToolStripMenuItem(Ui.T("Temperatura","Temperature"));
        _celsius=new ToolStripMenuItem("°C",null,(_,_)=>SetTemperature(TemperatureUnit.Celsius));
        _fahrenheit=new ToolStripMenuItem("°F",null,(_,_)=>SetTemperature(TemperatureUnit.Fahrenheit));
        units.DropDownItems.AddRange(new ToolStripItem[]{_celsius,_fahrenheit});
        _menu.Items.Add(units);
        var wind=new ToolStripMenuItem(Ui.T("Jednostka wiatru","Wind unit"));
        _kmh=new ToolStripMenuItem("km/h",null,(_,_)=>SetWind(WindUnit.Kmh));
        _mph=new ToolStripMenuItem("mph",null,(_,_)=>SetWind(WindUnit.Mph));
        wind.DropDownItems.AddRange(new ToolStripItem[]{_kmh,_mph});
        _menu.Items.Add(wind);
        _menu.Items.Add(new ToolStripSeparator());
        _startup=new ToolStripMenuItem(Ui.T("Uruchamiaj z Windowsem","Start with Windows"),null,(_,_)=>ToggleStartup());
        _menu.Items.Add(_startup);
        _menu.Items.Add(Ui.T("Otwórz stronę Atmosphere","Open Atmosphere website"),null,(_,_)=>OpenWebsite());
        _menu.Items.Add(Ui.T("Zakończ","Exit"),null,(_,_)=>ExitThread());
        _menu.Opening+=(_,_)=>UpdateMenu();
        _tray.ContextMenuStrip=_menu;
        _tray.MouseClick+=(_,eventArgs)=>{if(eventArgs.Button==MouseButtons.Left)TogglePopup();};
        _popup.RefreshRequested+=async ()=>await RefreshAsync(true);
        _popup.CityRequested+=ChooseCity;
        _popup.WebsiteRequested+=OpenWebsite;
        Render();
        _tray.Visible=true;
        _timer.Tick+=async (_,_)=>{Render();await RefreshAsync(false);};
        _first.Tick+=async (_,_)=>{
            _first.Stop();
            if(_settings.City is null)ChooseCity();
            else await RefreshAsync(false);
        };
        _timer.Start();_first.Start();
    }

    private void UpdateMenu()
    {
        _celsius.Checked=_settings.TemperatureUnit==TemperatureUnit.Celsius;
        _fahrenheit.Checked=_settings.TemperatureUnit==TemperatureUnit.Fahrenheit;
        _kmh.Checked=_settings.WindUnit==WindUnit.Kmh;
        _mph.Checked=_settings.WindUnit==WindUnit.Mph;
        _startup.Checked=StartupRegistration.IsEnabled();
    }

    private void TogglePopup()
    {
        Render();
        _popup.ToggleAt(Cursor.Position);
    }

    private void ChooseCity()
    {
        if(_choosing||_disposing)return;
        _choosing=true;
        _popup.Hide();
        try
        {
            using var dialog=new CityDialog(_api,_settings.City);
            if(dialog.ShowDialog()!=DialogResult.OK||dialog.SelectedCity is not City city)return;
            bool changed=_settings.City?.Key!=city.Key;
            _settings=_settings with {City=city};
            _notice=null;
            SaveSettings();
            if(changed)
            {
                _failed=false;
                _snapshot=_store.LoadForecast(city);
                if(_snapshot is not null&&!_attempts.ContainsKey(city.Key))_attempts[city.Key]=_snapshot.FetchedAt;
                if(_fetching){_pending=true;_activeRequest?.Cancel();}
            }
            Render();
            _=RefreshAsync(true);
        }
        finally {_choosing=false;}
    }

    private void SaveSettings()
    {
        if(!_store.Save(_settings))
            _notice=Ui.T("Nie zapisano ustawień na dysku.","Settings could not be saved.");
    }

    private void SetTemperature(TemperatureUnit unit)
    {
        _settings=_settings with {TemperatureUnit=unit};
        SaveSettings();Render();
    }

    private void SetWind(WindUnit unit)
    {
        _settings=_settings with {WindUnit=unit};
        SaveSettings();Render();
    }

    private void ToggleStartup()
    {
        try
        {
            StartupRegistration.SetEnabled(!StartupRegistration.IsEnabled());
            UpdateMenu();
        }
        catch(Exception ex) when(ex is UnauthorizedAccessException or System.Security.SecurityException or IOException or InvalidOperationException)
        {
            MessageBox.Show(Ui.T("Nie udało się zmienić autostartu.","Could not change startup settings."),
                "Atmosphere",MessageBoxButtons.OK,MessageBoxIcon.Warning);
        }
    }

    private void OpenWebsite()
    {
        try { Process.Start(new ProcessStartInfo {FileName=WeatherApi.Home,UseShellExecute=true}); }
        catch(Exception ex) when(ex is System.ComponentModel.Win32Exception or InvalidOperationException)
        { MessageBox.Show(Ui.T("Nie znaleziono przeglądarki.","No browser found."),"Atmosphere"); }
    }

    private async Task RefreshAsync(bool manual)
    {
        if(_disposing)return;
        if(_settings.City is not City city)
        {
            if(manual)ChooseCity();
            return;
        }
        if(_fetching)return;
        DateTimeOffset now=DateTimeOffset.UtcNow;
        DateTimeOffset? attempted=_attempts.TryGetValue(city.Key,out var last)?last:null;
        if(!WeatherRules.IsDue(attempted,now,manual))
        {
            if(manual)
            {
                _notice=Ui.T("Odczekaj 5 minut między ręcznymi odświeżeniami.",
                    "Wait 5 minutes between manual refreshes.");
                Render();
            }
            return;
        }

        _attempts[city.Key]=now;
        if(_attempts.Count>8)
        {
            string oldest=_attempts.Where(pair=>pair.Key!=city.Key).MinBy(pair=>pair.Value).Key;
            _attempts.Remove(oldest);
        }
        var request=new CancellationTokenSource();
        _activeRequest=request;
        _fetching=true;_notice=null;
        Render();
        try
        {
            var forecast=await _api.WeatherAsync(city,request.Token);
            if(!_disposing&&!request.IsCancellationRequested&&_settings.City?.Key==city.Key)
            {
                if(_snapshot is null||forecast.FetchedAt>=_snapshot.FetchedAt)
                {
                    _snapshot=forecast;
                    _failed=false;
                    if(!_store.SaveForecast(city,forecast))
                        _notice=Ui.T("Nie zapisano prognozy do pamięci.","Forecast could not be cached.");
                }
                else _failed=true; // Never replace a newer snapshot with an older one.
            }
        }
        catch(ObjectDisposedException) when(_disposing) {}
        catch(Exception ex) when(ex is HttpRequestException or OperationCanceledException or JsonException or IOException)
        {
            if(!_disposing&&!request.IsCancellationRequested&&_settings.City?.Key==city.Key)_failed=true;
        }
        finally
        {
            request.Dispose();_activeRequest=null;_fetching=false;
            if(!_disposing)
            {
                Render();
                if(_pending){_pending=false;await RefreshAsync(true);}
            }
        }
    }

    private void Render()
    {
        if(_disposing)return;
        DateTimeOffset now=DateTimeOffset.UtcNow;
        string text=WeatherText.TrayTemperature(_snapshot?.Temperature,_settings.TemperatureUnit);
        bool stale=_snapshot?.IsStale(now)==true||_failed;
        string key=text+":"+stale;
        if(_icon is null||key!=_iconKey)
        {
            Icon next=TrayIconFactory.Create(text,stale);
            _tray.Icon=next;
            _icon?.Dispose();
            _icon=next;_iconKey=key;
        }
        string tooltip=WeatherText.Tooltip(_settings.City,_snapshot,_settings.TemperatureUnit,now,_failed,Ui.Polish,Ui.Culture);
        _tray.Text=tooltip.Length>127?tooltip[..127]:tooltip;
        _popup.Render(_settings,_snapshot,now,_fetching,_failed,_notice);
    }

    protected override void ExitThreadCore()
    {
        _disposing=true;
        _timer.Stop();_first.Stop();
        _activeRequest?.Cancel();
        _tray.Visible=false;
        base.ExitThreadCore();
    }

    protected override void Dispose(bool disposing)
    {
        if(disposing&&!_disposed)
        {
            _disposed=true;
            _disposing=true;
            _timer.Stop();_first.Stop();
            _timer.Dispose();_first.Dispose();
            _activeRequest?.Cancel();
            _tray.Visible=false;
            _tray.Dispose();_menu.Dispose();_icon?.Dispose();_popup.Dispose();_api.Dispose();
        }
        base.Dispose(disposing);
    }
}
