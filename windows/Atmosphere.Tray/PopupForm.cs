using Atmosphere.Core;

namespace Atmosphere.Tray;

internal sealed class PopupForm : Form
{
    private readonly Label _city=Ui.Label("",16,true);
    private readonly Label _temperature=Ui.Label("—",36,true);
    private readonly Label _condition=Ui.Label("",12,true);
    private readonly Label _wind=Ui.Label();
    private readonly Label _rain=Ui.Label();
    private readonly Label _status=Ui.Label("",10);
    private readonly Label _hoursTitle=Ui.Label(Ui.T("Kolejne godziny","Next hours"),12,true);
    private readonly Label _hoursEmpty=Ui.Label(Ui.T("Prognoza godzinowa niedostępna","Hourly forecast unavailable"));
    private readonly TableLayoutPanel _hours=new() { Dock=DockStyle.Fill, ColumnCount=4, RowCount=7, BackColor=Ui.Panel };
    private readonly Label[,] _cells=new Label[6,4];
    private readonly Button _refresh=Ui.Button(Ui.T("Odśwież","Refresh"));
    private readonly Button _select=Ui.Button(Ui.T("Zmień miasto","Choose city"));
    private readonly Button _website=Ui.Button(Ui.T("Otwórz stronę","Open website"));

    internal event Action? RefreshRequested;
    internal event Action? CityRequested;
    internal event Action? WebsiteRequested;

    internal PopupForm()
    {
        Text="Atmosphere";
        AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(440,445);
        FormBorderStyle=FormBorderStyle.FixedToolWindow;
        ShowInTaskbar=false;
        StartPosition=FormStartPosition.Manual;
        TopMost=true;
        MaximizeBox=false;
        MinimizeBox=false;
        BackColor=Ui.Background;
        ForeColor=Ui.Text;
        Font=new Font("Segoe UI",10);
        KeyPreview=true;
        KeyDown+=(_,eventArgs)=>{if(eventArgs.KeyCode==Keys.Escape) Hide();};
        Deactivate+=(_,_)=>Hide();
        FormClosing+=(_,eventArgs)=>{
            if(eventArgs.CloseReason==CloseReason.UserClosing) { eventArgs.Cancel=true; Hide(); }
        };
        _refresh.Click+=(_,_)=>RefreshRequested?.Invoke();
        _select.Click+=(_,_)=>CityRequested?.Invoke();
        _website.Click+=(_,_)=>WebsiteRequested?.Invoke();
        _status.ForeColor=Ui.Muted;
        _hoursEmpty.ForeColor=Ui.Muted;
        _temperature.ForeColor=Ui.Accent;

        var root=new TableLayoutPanel { Dock=DockStyle.Fill, Padding=new Padding(14), ColumnCount=1, RowCount=8 };
        foreach(var height in new float[] {34,68,31,53,28})
            root.RowStyles.Add(new RowStyle(SizeType.Absolute,height));
        root.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        root.RowStyles.Add(new RowStyle(SizeType.Absolute,8));
        root.RowStyles.Add(new RowStyle(SizeType.Absolute,41));
        root.Controls.Add(_city,0,0);
        var hero=new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=2,BackColor=Ui.Panel,Padding=new Padding(7,0,7,0) };
        hero.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,48));
        hero.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,52));
        _condition.AutoEllipsis=false;
        hero.Controls.Add(_temperature,0,0);
        hero.Controls.Add(_condition,1,0);
        root.Controls.Add(hero,0,1);
        var metrics=new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=2 };
        metrics.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
        metrics.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
        metrics.Controls.Add(_wind,0,0);metrics.Controls.Add(_rain,1,0);
        root.Controls.Add(metrics,0,2);
        _status.AutoEllipsis=false;
        root.Controls.Add(_status,0,3);
        root.Controls.Add(_hoursTitle,0,4);
        var stack=new Panel { Dock=DockStyle.Fill };
        foreach (var width in new float[]{22,24,27,27}) _hours.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,width));
        var headings=new[]{Ui.T("Godz.","Time"),Ui.T("Temp.","Temp."),Ui.T("Opad %","Rain %"),Ui.T("Wiatr","Wind")};
        for(int c=0;c<4;c++)
        {
            var label=Ui.Label(headings[c],9,true);
            label.ForeColor=Ui.Muted;
            label.TextAlign=ContentAlignment.MiddleCenter;
            label.Margin=Padding.Empty;
            _hours.Controls.Add(label,c,0);
        }
        _hours.RowStyles.Add(new RowStyle(SizeType.Absolute,24));
        for(int r=0;r<6;r++)
        {
            _hours.RowStyles.Add(new RowStyle(SizeType.Percent,100f/6));
            for(int c=0;c<4;c++)
            {
                var cell=Ui.Label("",9.5f,c==1);
                cell.Margin=Padding.Empty;
                cell.TextAlign=ContentAlignment.MiddleCenter;
                _cells[r,c]=cell;
                _hours.Controls.Add(cell,c,r+1);
            }
        }
        stack.Controls.Add(_hours);
        stack.Controls.Add(_hoursEmpty);
        root.Controls.Add(stack,0,5);
        var buttons=new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=3 };
        for(int i=0;i<3;i++) buttons.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100f/3));
        buttons.Controls.Add(_refresh,0,0);buttons.Controls.Add(_select,1,0);buttons.Controls.Add(_website,2,0);
        root.Controls.Add(buttons,0,7);
        Controls.Add(root);
    }

    internal void Render(AppSettings settings,ForecastSnapshot? snapshot,DateTimeOffset now,
        bool loading,bool failed,string? notice)
    {
        var pl=Ui.Polish;
        var culture=Ui.Culture;
        _city.Text=settings.City?.Label??Ui.T("Wybierz miasto","Choose a city");
        _temperature.Text=WeatherText.Temperature(snapshot?.Temperature,settings.TemperatureUnit,culture);
        _condition.Text=WeatherText.Condition(snapshot?.WeatherCode,pl);
        _wind.Text=Ui.T("Wiatr: ","Wind: ")+WeatherText.Wind(snapshot?.WindSpeed,settings.WindUnit,culture);
        _rain.Text=Ui.T("Szansa opadu: ","Rain chance: ")+WeatherText.Rain(snapshot?.RainProbability,culture);
        _refresh.Enabled=!loading && settings.City is not null;
        _status.ForeColor=Ui.Muted;
        if(snapshot is null)
        {
            _status.Text=settings.City is null ?
                Ui.T("Wybierz miasto, aby pobierać prognozę. Nie używamy GPS.","Choose a city to get forecasts. GPS is not used.") :
                loading ? Ui.T("Pobieranie prognozy…","Loading forecast…") :
                failed ? Ui.T("Pogoda niedostępna. Sprawdź internet i odśwież.","Weather unavailable. Check your connection and refresh.") :
                Ui.T("Oczekiwanie na prognozę.","Waiting for a forecast.");
            if(failed) _status.ForeColor=Ui.Amber;
        }
        else
        {
            bool stale=snapshot.IsStale(now);
            string prefix=stale?Ui.T("NIEAKTUALNE • ","STALE • "):failed?Ui.T("Zapisane • ","Cached • "):"";
            string valid=WeatherText.LocalTime(snapshot.ValidAt,snapshot.TimeZone,culture,true);
            string fetched=WeatherText.LocalTime(snapshot.FetchedAt,snapshot.TimeZone,culture,true);
            string zone=WeatherText.ResolveTimeZone(snapshot.TimeZone).Name;
            _status.Text=prefix+Ui.T("Prognoza: ","Forecast: ")+valid+"\n"+
                Ui.T("Pobrano: ","Fetched: ")+fetched+" · "+zone;
            if(stale||failed) _status.ForeColor=Ui.Amber;
        }
        if(!string.IsNullOrWhiteSpace(notice)) _status.Text+="\n"+notice;
        else if(loading && snapshot is not null) _status.Text+="\n"+Ui.T("Odświeżanie…","Refreshing…");

        var hours=snapshot?.FutureHours(now)??Array.Empty<ForecastHour>();
        _hours.Visible=hours.Count>0;
        _hoursEmpty.Visible=hours.Count==0;
        if(hours.Count==0) _hoursEmpty.BringToFront();
        else _hours.BringToFront();
        for(int i=0;i<6;i++)
        {
            var row=i<hours.Count?hours[i]:null;
            _cells[i,0].Text=row is null?"":WeatherText.LocalTime(row.Time,snapshot!.TimeZone,culture);
            _cells[i,1].Text=row is null?"":WeatherText.Temperature(row.Temperature,settings.TemperatureUnit,culture);
            _cells[i,2].Text=row is null?"":WeatherText.Rain(row.RainProbability,culture);
            _cells[i,3].Text=row is null?"":WeatherText.Wind(row.WindSpeed,settings.WindUnit,culture);
        }
    }

    internal void ToggleAt(Point anchor)
    {
        if(Visible){Hide();return;}
        var work=Screen.FromPoint(anchor).WorkingArea;
        int x=Math.Max(work.Left,Math.Min(anchor.X-Width+24,work.Right-Width));
        int y=anchor.Y<work.Top?work.Top:Math.Max(work.Top,Math.Min(anchor.Y-Height-8,work.Bottom-Height));
        Location=new Point(x,y);
        Show();
        Activate();
    }
}
