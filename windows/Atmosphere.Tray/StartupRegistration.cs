using Microsoft.Win32;

namespace Atmosphere.Tray;

internal static class StartupRegistration
{
    private const string RunKey=@"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string Name="AtmosphereTray";
    private static string Command => "\""+(Environment.ProcessPath ?? throw new InvalidOperationException("Executable path unavailable."))+"\"";

    internal static bool IsEnabled()
    {
        try
        {
            using var key=Registry.CurrentUser.OpenSubKey(RunKey);
            return string.Equals(key?.GetValue(Name) as string,Command,StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or System.Security.SecurityException or IOException)
        { return false; }
    }

    // Only called in response to the user's explicit menu toggle. No admin or global machine changes.
    internal static void SetEnabled(bool enable)
    {
        if (enable)
        {
            using var key=Registry.CurrentUser.CreateSubKey(RunKey);
            key.SetValue(Name,Command,RegistryValueKind.String);
        }
        else
        {
            using var key=Registry.CurrentUser.OpenSubKey(RunKey,writable:true);
            key?.DeleteValue(Name,throwOnMissingValue:false);
        }
    }
}
