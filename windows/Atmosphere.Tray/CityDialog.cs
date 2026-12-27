using Atmosphere.Core;

namespace Atmosphere.Tray;

internal sealed class CityDialog : Form
{
    private readonly WeatherApi _api;
    private readonly CancellationTokenSource _lifetime=new();
    private readonly TextBox _query=new() { Dock=DockStyle.Fill,MaxLength=100 };
    private readonly Button _search=Ui.Button(Ui.T("Szukaj","Search"));
    private readonly Button _choose=Ui.Button(Ui.T("Wybierz","Select"));
    private readonly Label _status=Ui.Label(Ui.T("Wpisz co najmniej 2 znaki i wyszukaj.","Enter at least 2 characters and search."));
    private readonly ListBox _results=new() { Dock=DockStyle.Fill,IntegralHeight=false };
    private IReadOnlyList<City> _cities=Array.Empty<City>();
    private bool _lifetimeDisposed;

    internal City? SelectedCity { get; private set; }

    internal CityDialog(WeatherApi api,City? previous)
    {
        _api=api;
        Text=Ui.T("Wybierz miasto — Atmosphere","Choose a city — Atmosphere");
        StartPosition=FormStartPosition.CenterScreen;
        AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(435,365);
        FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=false;MinimizeBox=false;
        BackColor=Ui.Background;ForeColor=Ui.Text;Font=new Font("Segoe UI",10);
        var layout=new TableLayoutPanel { Dock=DockStyle.Fill,Padding=new Padding(14),ColumnCount=1,RowCount=5 };
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,30));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,45));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,42));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,44));
        layout.Controls.Add(Ui.Label(Ui.T("Miasto dla paska zadań","City for the notification area"),14,true),0,0);
        var searchPanel=new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=2 };
        searchPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,72));
        searchPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,28));
        _query.Text=previous?.Name??"";
        _query.PlaceholderText=Ui.T("np. Wrocław","e.g. Warsaw");
        searchPanel.Controls.Add(_query,0,0);searchPanel.Controls.Add(_search,1,0);
        layout.Controls.Add(searchPanel,0,1);
        _status.ForeColor=Ui.Muted;_status.AutoEllipsis=false;
        layout.Controls.Add(_status,0,2);
        _results.BackColor=Ui.Panel;_results.ForeColor=Ui.Text;
        layout.Controls.Add(_results,0,3);
        var footer=new TableLayoutPanel { Dock=DockStyle.Fill,ColumnCount=2 };
        footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
        footer.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
        var cancel=Ui.Button(Ui.T("Anuluj","Cancel"));
        cancel.DialogResult=DialogResult.Cancel;
        footer.Controls.Add(cancel,0,0);footer.Controls.Add(_choose,1,0);
        layout.Controls.Add(footer,0,4);
        Controls.Add(layout);
        AcceptButton=_search;CancelButton=cancel;_choose.Enabled=false;
        _search.Click+=async (_,_)=>await SearchAsync();
        _results.SelectedIndexChanged+=(_,_)=>_choose.Enabled=_results.SelectedIndex>=0;
        _results.DoubleClick+=(_,_)=>SelectResult();
        _choose.Click+=(_,_)=>SelectResult();
        FormClosed+=(_,_)=>_lifetime.Cancel();
    }

    private async Task SearchAsync()
    {
        if(!_search.Enabled)return;
        var query=_query.Text.Trim();
        if(query.Length<2){_status.Text=Ui.T("Wpisz co najmniej 2 znaki.","Enter at least 2 characters.");return;}
        _search.Enabled=false;_choose.Enabled=false;_results.Items.Clear();_cities=Array.Empty<City>();
        _status.Text=Ui.T("Wyszukiwanie…","Searching…");
        try
        {
            var found=await _api.SearchAsync(query,Ui.Polish,_lifetime.Token);
            if(IsDisposed||_lifetime.IsCancellationRequested)return;
            _cities=found;
            foreach(var city in found)_results.Items.Add(city.Label);
            _status.Text=found.Count>0?Ui.T("Wybierz miasto z listy.","Select a city from the list."):
                Ui.T("Nie znaleziono miast.","No matching cities.");
        }
        catch(Exception ex) when(ex is HttpRequestException or OperationCanceledException or System.Text.Json.JsonException or ArgumentException or IOException)
        {
            if(!IsDisposed&&!_lifetime.IsCancellationRequested)
                _status.Text=Ui.T("Wyszukiwanie niedostępne. Sprawdź połączenie.","Search unavailable. Check your connection.");
        }
        finally { if(!IsDisposed&&!_lifetime.IsCancellationRequested)_search.Enabled=true; }
    }

    private void SelectResult()
    {
        int index=_results.SelectedIndex;
        if(index<0||index>=_cities.Count)return;
        SelectedCity=_cities[index];DialogResult=DialogResult.OK;Close();
    }

    protected override void Dispose(bool disposing)
    {
        if(disposing&&!_lifetimeDisposed){_lifetimeDisposed=true;_lifetime.Cancel();_lifetime.Dispose();}
        base.Dispose(disposing);
    }
}
