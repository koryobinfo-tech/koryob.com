package tj.burger.delivery;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name="TfsTelegramLink")
public class TfsTelegramLinkPlugin extends Plugin {
 @PluginMethod public void open(PluginCall call) {
  String url=call.getString("url");
  if(url==null||!url.matches("https://t\\.me/KoryobVerifyBot\\?start=[A-Za-z0-9_-]{43}")){
   call.reject("INVALID_TELEGRAM_URL");return;
  }
  try {getActivity().startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)));call.resolve();}
  catch(Exception e){call.reject("TELEGRAM_OPEN_FAILED");}
 }
}
