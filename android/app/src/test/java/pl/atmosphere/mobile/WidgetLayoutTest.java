package pl.atmosphere.mobile;

import org.junit.Test;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import javax.xml.parsers.DocumentBuilderFactory;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Set;

import static org.junit.Assert.*;

public class WidgetLayoutTest {
    private static final String ANDROID="http://schemas.android.com/apk/res/android";
    private Path resources() {
        for (String candidate:new String[]{"src/main/res","app/src/main/res","android/app/src/main/res"}) {
            Path path=Path.of(candidate);
            if (Files.isDirectory(path)) return path;
        }
        throw new AssertionError("Android resource directory absent");
    }

    private Element xml(Path path) throws Exception {
        DocumentBuilderFactory factory=DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(true);
        return factory.newDocumentBuilder().parse(path.toFile()).getDocumentElement();
    }

    private int dimension(Element root,String attr) {
        return Integer.parseInt(root.getAttributeNS(ANDROID,attr).replace("dp",""));
    }

    @Test public void threeWidgetMetadataSizesSupportApi26AndExplicitApi31Targets() throws Exception {
        String[] names={"weather_widget_small_info","weather_widget_info","weather_widget_large_info"};
        String[] layouts={"widget_weather_small","widget_weather","widget_weather_large"};
        String[] widths={"2","4","4"};
        String[] heights={"2","3","4"};
        int priorHeight=0;
        for (int i=0;i<names.length;i++) {
            Element base=xml(resources().resolve("xml/"+names[i]+".xml"));
            Element v31=xml(resources().resolve("xml-v31/"+names[i]+".xml"));
            assertFalse(base.hasAttributeNS(ANDROID,"targetCellWidth"));
            assertFalse(base.hasAttributeNS(ANDROID,"previewLayout"));
            assertEquals("@layout/"+layouts[i],base.getAttributeNS(ANDROID,"initialLayout"));
            assertEquals("3600000",base.getAttributeNS(ANDROID,"updatePeriodMillis"));
            assertTrue(dimension(base,"minHeight")>priorHeight);
            priorHeight=dimension(base,"minHeight");
            assertEquals(widths[i],v31.getAttributeNS(ANDROID,"targetCellWidth"));
            assertEquals(heights[i],v31.getAttributeNS(ANDROID,"targetCellHeight"));
            assertEquals("@layout/"+layouts[i],v31.getAttributeNS(ANDROID,"previewLayout"));
        }
    }

    private Set<String> ids(Element root) {
        Set<String> ids=new HashSet<>();
        NodeList elements=root.getElementsByTagName("*");
        ids.add(root.getAttributeNS(ANDROID,"id"));
        for (int i=0;i<elements.getLength();i++) ids.add(((Element)elements.item(i)).getAttributeNS(ANDROID,"id"));
        return ids;
    }

    @Test public void allLayoutsHaveCommonClickableViewsAndLargeHasSixHours() throws Exception {
        for (String name:new String[]{"widget_weather_small","widget_weather","widget_weather_large"}) {
            Set<String> ids=ids(xml(resources().resolve("layout/"+name+".xml")));
            for (String view:new String[]{"widget_root","widget_place","widget_temperature","widget_condition",
                "widget_status","widget_config","widget_refresh"}) assertTrue(name+" missing "+view,ids.contains("@+id/"+view));
            if (!name.equals("widget_weather_small")) {
                assertTrue(ids.contains("@+id/widget_wind"));
                assertTrue(ids.contains("@+id/widget_rain"));
            }
            if (!name.equals("widget_weather")) assertTrue(ids.contains("@+id/widget_condition_icon"));
            if (name.equals("widget_weather_large")) {
                for (int i=1;i<=6;i++) assertTrue(ids.contains("@+id/widget_hour_"+i));
                assertTrue(ids.contains("@+id/widget_hours_empty"));
            }
        }
        Element manifest=xml(resources().resolve("../AndroidManifest.xml"));
        NodeList receivers=manifest.getElementsByTagName("receiver");
        Set<String> names=new HashSet<>();
        for (int i=0;i<receivers.getLength();i++) {
            Element item=(Element)receivers.item(i);
            names.add(item.getAttributeNS(ANDROID,"name"));
            assertEquals("false",item.getAttributeNS(ANDROID,"exported"));
        }
        assertTrue(names.contains(".WeatherWidgetProvider"));
        assertTrue(names.contains(".SmallWeatherWidgetProvider"));
        assertTrue(names.contains(".LargeWeatherWidgetProvider"));
    }
}
