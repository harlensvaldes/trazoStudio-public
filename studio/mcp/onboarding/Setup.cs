// TrazoStudio MCP onboarding candidate; never starts services or edits settings.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

namespace TrazoStudio.McpOnboarding {
  internal sealed class SetupPaths {
    public readonly string Package, Bridge, Workspace, Command, Cwd;
    public readonly string[] Args;
    public SetupPaths(string package, string bridge, string workspace, bool disableMedia) {
      Package=Paths.LocalDirectory(package,"Instalación TrazoStudio");
      Bridge=Paths.LocalDirectory(bridge,"Carpeta del puente MCP");
      Workspace=Paths.LocalDirectory(workspace,"Carpeta de proyecto");
      if (Paths.Within(Workspace,Package)||Paths.Within(Package,Workspace)||
          Paths.Within(Workspace,Bridge)||Paths.Within(Bridge,Workspace))
        throw new SetupException("La carpeta de proyecto debe estar fuera de la instalación y del puente.");
      Paths.EnsureDedicated(Workspace);
      foreach (string file in new[]{"secure_launcher.py","managed_server.py","local_boundary.py","payload\\runtime\\python\\python.exe"})
        Paths.RegularFile(Path.Combine(Package,file),"Instalación TrazoStudio incompleta");
      foreach (string file in new[]{"server.py","native.py","workspace.py","routes.json","snapshots.py","artist.py"})
        Paths.RegularFile(Path.Combine(Bridge,file),"Puente MCP incompleto; falta el archivo "+file);
      foreach (string file in new[]{"payload\\app\\agents\\dibujante-bocetos\\runtime.lock.json","payload\\app\\scripts\\artist_runtime_manifest.py","payload\\app\\scripts\\candidate_integration.py","payload\\app\\scripts\\resolve_style_catalogs.py"})
        Paths.RegularFile(Path.Combine(Package,file),"Protocolo artistico incompleto; utiliza el mismo candidato RC18");
      Command=Path.Combine(Package,"payload\\runtime\\python\\python.exe");
      Cwd=Bridge;
      var args=new List<string>{"-I","-B",Path.Combine(Bridge,"server.py"),"--package",Package,"--workspace",Workspace,"--authorize-local-agent"};
      if(disableMedia) args.Add("--disable-media");
      Args=args.ToArray();
    }
    public string CopilotRoot() {
      // The VS Code workspace root contains its local config; only its selected
      // project subfolder is passed as --workspace to the TrazoStudio bridge.
      string root=Paths.LocalDirectory(Path.GetDirectoryName(Workspace),"Carpeta raíz de VS Code");
      Paths.EnsureDedicated(root);
      if(Paths.Within(root,Package)||Paths.Within(Package,root)||
         Paths.Within(root,Bridge)||Paths.Within(Bridge,root))
        throw new SetupException("La carpeta raíz de VS Code debe estar fuera de la instalación y del puente. Crea una carpeta dedicada con una subcarpeta para los archivos del proyecto.");
      return root;
    }
  }
  internal sealed class SetupException : Exception { public SetupException(string message):base(message){} }
  internal static class Paths {
    private static Regex DrivePath=new Regex(@"^[A-Za-z]:[\\/]",RegexOptions.CultureInvariant);
    private static Regex Reserved=new Regex(@"^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(\.|$)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
    private static bool Equal(string a,string b) { return String.Equals(a,b,StringComparison.OrdinalIgnoreCase); }
    private static string Trim(string p) { return p.TrimEnd('\\','/'); }
    public static bool Within(string child,string parent) {
      child=Trim(child); parent=Trim(parent);
      return Equal(child,parent)||child.StartsWith(parent+"\\",StringComparison.OrdinalIgnoreCase);
    }
    public static string LocalDirectory(string raw,string role) {
      if(String.IsNullOrWhiteSpace(raw)) throw new SetupException(role+": selecciona una carpeta existente.");
      if(raw!=raw.Trim()||!DrivePath.IsMatch(raw)||raw.IndexOf('%')>=0||raw.Contains("\u0024{")||
         raw.Skip(2).Any(c=>Char.IsControl(c)||"<>:\"|?*".IndexOf(c)>=0))
        throw new SetupException(role+": usa una ruta local absoluta sin plantillas, caracteres especiales de dispositivo ni red.");
      string path=raw.Replace('/','\\');
      string[] parts=path.Substring(3).Split('\\');
      for(int i=0;i<parts.Length;i++) {
        string part=parts[i];
        if(part.Length==0&&i==parts.Length-1) continue;
        if(part.Length==0||part=="."||part==".."||part!=part.Trim()||part.EndsWith(".")||Reserved.IsMatch(part))
          throw new SetupException(role+": la ruta contiene un componente no permitido.");
      }
      try {
        string full=Path.GetFullPath(path);
        string root=Path.GetPathRoot(full);
        var drive=new DriveInfo(root);
        if(drive.DriveType!=DriveType.Fixed||!drive.IsReady||!Equal(drive.DriveFormat,"NTFS"))
          throw new SetupException(role+": elige un disco local fijo NTFS.");
        var node=new DirectoryInfo(full);
        if(!node.Exists) throw new SetupException(role+": la carpeta no existe o no es accesible.");
        for(var cur=node;cur!=null;cur=cur.Parent) {
          var attrs=File.GetAttributes(cur.FullName);
          if((attrs&FileAttributes.ReparsePoint)!=0||(attrs&FileAttributes.Directory)==0)
            throw new SetupException(role+": no se admiten enlaces, uniones ni puntos de reanálisis.");
        }
        if(Equal(Trim(full),Trim(root))) throw new SetupException(role+": no elijas la raíz de un disco.");
        return Trim(full);
      } catch(SetupException){throw;}
        catch(Exception){throw new SetupException(role+": no pudo comprobarse la ruta. Revisa permisos y ubicación.");}
    }
    public static void EnsureDedicated(string path) {
      var broad=new List<string>();
      foreach(Environment.SpecialFolder s in new[]{Environment.SpecialFolder.UserProfile,Environment.SpecialFolder.DesktopDirectory,Environment.SpecialFolder.MyDocuments,Environment.SpecialFolder.CommonDocuments,
        Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86,Environment.SpecialFolder.Windows,Environment.SpecialFolder.ApplicationData,Environment.SpecialFolder.LocalApplicationData,Environment.SpecialFolder.CommonApplicationData}) {
          string value=Environment.GetFolderPath(s); if(!String.IsNullOrEmpty(value)) broad.Add(value);
      }
      string home=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
      if(!String.IsNullOrEmpty(home)) broad.Add(Path.Combine(home,"Downloads"));
      if(broad.Any(p=>Within(p,path)))
        throw new SetupException("Elige una subcarpeta dedicada al proyecto, no una carpeta general como Inicio, Documentos o Descargas.");
      foreach(Environment.SpecialFolder s in new[]{Environment.SpecialFolder.Windows,Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86,Environment.SpecialFolder.ApplicationData,Environment.SpecialFolder.LocalApplicationData,Environment.SpecialFolder.CommonApplicationData}) {
        string value=Environment.GetFolderPath(s);
        if(!String.IsNullOrEmpty(value)&&Within(path,value))
          throw new SetupException("La carpeta de proyecto no puede estar dentro de una ubicación de sistema o aplicaciones.");
      }
    }
    [StructLayout(LayoutKind.Sequential)] private struct FileInfoWin {
      public uint Attributes; public System.Runtime.InteropServices.ComTypes.FILETIME Creation,Access,Write;
      public uint VolumeSerial, SizeHigh, SizeLow, NumberOfLinks, IndexHigh, IndexLow;
    }
    [DllImport("kernel32.dll",SetLastError=true)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle h,out FileInfoWin info);
    public static void RegularFile(string path,string message) {
      try {
        LocalDirectory(Path.GetDirectoryName(path),"Dependencia");
        FileAttributes attrs=File.GetAttributes(path);
        if((attrs&(FileAttributes.Directory|FileAttributes.ReparsePoint))!=0) throw new SetupException(message+": tipo de archivo no permitido.");
        using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)) {
          FileInfoWin info;
          if(!GetFileInformationByHandle(file.SafeFileHandle,out info)||info.NumberOfLinks!=1)
            throw new SetupException(message+": no pudo verificarse un archivo ordinario de enlace único.");
        }
      } catch(SetupException){throw;}
        catch(Exception){throw new SetupException(message+". Comprueba la carpeta elegida.");}
    }
  }
  internal enum LocalClient { Codex, ClaudeDesktop, CopilotWorkspace }
  internal static class ConfigText {
    public static string Q(string text) {
      var b=new StringBuilder("\"");
      foreach(char c in text) {
        if(c=='\\')b.Append("\\\\"); else if(c=='"')b.Append("\\\"");
        else if(Char.IsControl(c))b.Append("\\u").Append(((int)c).ToString("x4"));
        else b.Append(c);
      }
      return b.Append('"').ToString();
    }
    public static string Make(SetupPaths paths,LocalClient client) {
      string a=String.Join(", ",paths.Args.Select(Q).ToArray());
      if(client==LocalClient.Codex) return "[mcp_servers.trazostudio]\r\ncommand = "+Q(paths.Command)+"\r\nargs = ["+a+"]\r\ncwd = "+Q(paths.Cwd)+"\r\nstartup_timeout_sec = 120\r\ntool_timeout_sec = 2100\r\n";
      if(client==LocalClient.CopilotWorkspace) {
        paths.CopilotRoot();
        // Native portable Copilot workspace schema: no cwd, credentials or local
        // editor-only fields. All TrazoStudio tools remain subject to host approval.
        return "{\r\n  \"mcpServers\": {\r\n    \"trazostudio\": {\r\n      \"type\": \"stdio\",\r\n      \"command\": "+Q(paths.Command)+",\r\n      \"args\": ["+a+"],\r\n      \"tools\": [\"*\"]\r\n    }\r\n  }\r\n}\r\n";
      }
      if(client!=LocalClient.ClaudeDesktop) throw new SetupException("Selecciona un cliente compatible.");
      return "{\r\n  \"mcpServers\": {\r\n    \"trazostudio\": {\r\n      \"command\": "+Q(paths.Command)+",\r\n      \"args\": ["+a+"],\r\n      \"cwd\": "+Q(paths.Cwd)+"\r\n    }\r\n  }\r\n}\r\n";
    }
  }
  internal sealed class SetupForm:Form {
    private static readonly Color Ink=Color.FromArgb(25,41,49), Soft=Color.FromArgb(72,88,94), Accent=Color.FromArgb(173,66,8),
      Paper=Color.FromArgb(248,249,247), Green=Color.FromArgb(28,101,70), Red=Color.FromArgb(166,43,43);
    private Panel scroll; private TableLayoutPanel content; private TabControl tabs; private readonly List<Panel> scrolls=new List<Panel>();
    internal TextBox PackageBox,BridgeBox,WorkspaceBox,OutputBox;
    internal ComboBox ClientBox; internal CheckBox Consent,DisableMedia;
    internal Button Check,Generate,Copy; internal Label Status,HowTo,ConsentSummary,WorkspaceHelp;
    private string generated; private bool ready, loading=true, evidenceMode;
    public SetupForm(string package,string bridge,string workspace,bool evidence=false) {
      evidenceMode=evidence;
      Text="TrazoStudio • Conectar un asistente IA";
      Font=new Font("Segoe UI",10.0f);
      AutoScaleMode=AutoScaleMode.Font;
      AutoScaleDimensions=new SizeF(7F,17F);
      StartPosition=FormStartPosition.CenterScreen;
      MinimumSize=new Size(650,460);
      var wa=Screen.PrimaryScreen.WorkingArea;
      ClientSize=new Size(Math.Min(890,wa.Width-80),Math.Min(760,wa.Height-80));
      BackColor=Paper; ForeColor=Ink;
      var layout=new TableLayoutPanel{Dock=DockStyle.Fill,RowCount=2,ColumnCount=1,Padding=new Padding(12),BackColor=Paper};
      layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
      layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
      tabs=new TabControl{Dock=DockStyle.Fill,AccessibleName="Pasos para conectar TrazoStudio MCP",Margin=new Padding(0)};
      layout.Controls.Add(tabs,0,0);
      Status=Body("No conectado.",true,Soft);Status.AccessibleName="Estado de preparación";Status.Margin=new Padding(8,10,8,2);
      Status.Dock=DockStyle.Top;layout.Controls.Add(Status,0,1);Controls.Add(layout);
      CreatePage("1  ·  Carpetas y cliente");
      Add(Heading("Conectar un asistente IA",21f),3);
      Add(Body("TRAZOSTUDIO  /  MCP LOCAL  •  Configuración, no conexión en vivo.",true,Accent),6);
      Add(Body("El motor se inicia desde el cliente IA. Esta ventana no arranca servicios, no modifica ajustes ni necesita tokens.",false,Soft),10);
      Add(Heading("01  Verifica la instalación y el puente",13.5f),5);
      PackageBox=PathRow("Carpeta de TrazoStudio",package,"Examinar instalación");
      BridgeBox=PathRow("Carpeta del puente MCP (server.py)",bridge,"Examinar puente MCP");
      Add(Body("Solo elige un puente y una instalación de confianza: el cliente ejecutará su código.",false,Soft),10);
      Add(Heading("02  Elige una carpeta de proyecto",13.5f),4);
      WorkspaceBox=PathRow("Carpeta de proyecto existente (NTFS local)",workspace,"Examinar carpeta de proyecto");
      WorkspaceHelp=Body("Elige una subcarpeta dedicada con solo los materiales del proyecto. No uses Inicio, Documentos completos ni carpetas de sistema.",false,Soft);
      Add(WorkspaceHelp,8);
      Add(Heading("03  Elige el cliente local",13.5f),4);
      ClientBox=new ComboBox {DropDownStyle=ComboBoxStyle.DropDownList,Dock=DockStyle.Top,Height=30,AccessibleName="Cliente MCP local",Margin=new Padding(0,0,0,5)};
      ClientBox.Items.Add("Codex local / ChatGPT desktop local (TOML)");
      ClientBox.Items.Add("Claude Desktop local (JSON)");
      ClientBox.Items.Add("GitHub Copilot · espacio local de VS Code (.mcp.json)");
      ClientBox.SelectedIndex=0;
      Add(ClientBox,4);
      Add(Body("Formatos según documentación oficial; no se comprueba la instalación del cliente. El agente debe ejecutarse en este equipo, no en la nube, WSL ni un contenedor.",false,Soft),6);
      DisableMedia=new CheckBox {Text="Desactivar Media Tools (MP4/audio); conservar PNG/GIF.",AutoSize=true,AccessibleName="Desactivar Media Tools",Margin=new Padding(0)};
      Add(DisableMedia,6);
      Check=ActionButton("&Comprobar rutas y continuar",true);
      Check.Click+=delegate {if(CheckPaths())tabs.SelectedIndex=1;};
      Add(Check,4);
      CreatePage("2  ·  Permisos");
      Add(Heading("Autoriza esta conexión local",23f),8);
      Add(Body("Revisa el alcance antes de generar la configuración. Seleccionar una carpeta no concede privilegios fuera de ella.",false,Soft),16);
      ConsentSummary=Body("Carpeta aún no comprobada; vuelve al paso 1.",true,Soft);ConsentSummary.AccessibleName="Carpeta y cliente que se autorizan";Add(ConsentSummary,14);
      Add(Heading("04  Comprende los permisos",13.5f),4);
      Add(Card("Qué autorizas","• Lectura de archivos nombrados de esta carpeta y creación de archivos nuevos; no sobrescribe originales.\r\n• Herramientas de TrazoStudio. El puente no publica ni abre un servidor remoto.\r\n• El motor trabaja en tu equipo, pero tu cliente IA puede transmitir texto, referencias o previsualizaciones a su proveedor. Respeta las confirmaciones de tu cliente."),10);
      Consent=new CheckBox {Text="Autorizo la carpeta seleccionada y comprendo que el cliente ejecutará el puente.",AutoSize=true,AccessibleName="Autorización explícita de carpeta y ejecución",Margin=new Padding(0)};
      Add(Consent,9);
      var actions=new FlowLayoutPanel {Dock=DockStyle.Top,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,WrapContents=true,FlowDirection=FlowDirection.LeftToRight,Padding=new Padding(0),Margin=new Padding(0)};
      var back=ActionButton("&Volver a carpetas",false);back.Click+=delegate{tabs.SelectedIndex=0;};
      Generate=ActionButton("&Preparar configuración",true);Generate.Click+=delegate {if(Prepare())tabs.SelectedIndex=2;};
      actions.Controls.Add(back);actions.Controls.Add(Generate);Add(actions,4);
      Add(Body("Tu cliente puede solicitar su propio consentimiento para usar herramientas. Este asistente no modifica esas reglas.",false,Soft),12);
      CreatePage("3  ·  Configuración");
      Add(Heading("Configura tu cliente IA",23f),8);
      Add(Heading("05  Copia e incorpora la configuración",13.5f),4);
      OutputBox=new TextBox {ReadOnly=true,Multiline=true,WordWrap=true,ScrollBars=ScrollBars.Vertical,Font=new Font("Consolas",9.25f),BackColor=Color.White,ForeColor=Ink,Height=174,Dock=DockStyle.Top,AccessibleName="Configuración MCP generada",AccessibleDescription="Código listo para copiar si supera las verificaciones, no incluye credenciales"};
      OutputBox.Text="Aún no hay configuración. Comprueba las rutas y autoriza la carpeta.";
      Add(OutputBox,8);
      Copy=ActionButton("C&opiar configuración",true);Copy.Click+=delegate{CopyConfig();};Add(Copy,10);
      HowTo=Body("",false,Ink);Add(HowTo,13);
      Add(Card("Comprueba y desconecta","Tras incorporar la configuración, inicia una sesión local del cliente y pide: «Usa TrazoStudio MCP; ejecuta trazo_status y dime si el motor y Media Tools están disponibles.» El estado real lo devuelve el servidor; esta ventana nunca indica CONECTADO.\r\n\r\nPara revocar el acceso, cierra la sesión y la aplicación cliente por completo (también si queda en la bandeja). Desactiva o elimina solo la entrada trazostudio de su configuración y reinicia. Quitar el texto de configuración sin parar el cliente no garantiza que el proceso actual haya terminado. Tus proyectos se conservan."),12);
      Add(Body("Candidato privado. No redistribuyas el paquete con FFmpeg incluido. No conecta a cuentas ni modifica archivos de configuración.",false,Soft),4);
      foreach(TextBox box in new[]{PackageBox,BridgeBox,WorkspaceBox}) box.TextChanged+=delegate{InvalidateSetup();};
      ClientBox.SelectedIndexChanged+=delegate {InvalidateSetup();UpdateHowTo();};
      DisableMedia.CheckedChanged+=delegate {InvalidateSetup();};
      Consent.CheckedChanged+=delegate {
        if(!Consent.Checked&&generated!=null){generated=null;OutputBox.Text="Autorización retirada. Vuelve a autorizar para preparar una nueva configuración.";Status.Text="Sin autorización • No conectado.";}
        UpdateButtons();
      };
      tabs.SelectedIndexChanged+=delegate{RefreshWrap();};
      Shown+=delegate {RefreshWrap();};
      UpdateHowTo(); loading=false; CheckPaths(); RefreshWrap();
    }
    protected override bool ShowWithoutActivation {get{return evidenceMode;}}
    internal void ShowStep(int n) { tabs.SelectedIndex=n; }
    private void CreatePage(string name) {
      var page=new TabPage(name){BackColor=Paper,Padding=new Padding(5)};
      scroll=new Panel { Dock=DockStyle.Fill,AutoScroll=true,Padding=new Padding(15),BackColor=Paper,TabStop=false };
      content=new TableLayoutPanel {AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,ColumnCount=1,RowCount=0,Dock=DockStyle.Top,Padding=new Padding(0,0,0,20),Margin=new Padding(0)};
      content.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));scroll.Controls.Add(content);page.Controls.Add(scroll);tabs.TabPages.Add(page);
      scrolls.Add(scroll);
      scroll.SizeChanged+=delegate {RefreshWrap();};
      content.SizeChanged+=delegate {RefreshWrap();};
    }
    private void Add(Control control,int bottom) {
      control.Margin=new Padding(0,0,0,bottom);
      // Keep action buttons compact rather than stretching across the full form.
      if(control is Button) control.Anchor=AnchorStyles.Left; else control.Dock=DockStyle.Top;
      int row=content.RowCount++;
      content.RowStyles.Add(new RowStyle(SizeType.AutoSize));
      content.Controls.Add(control,0,row);
      control.TabIndex=row;
    }
    private Label Heading(string text,float size) {
      return new Label{Text=text,AutoSize=true,Font=new Font("Segoe UI Semibold",size),ForeColor=Ink,UseCompatibleTextRendering=false,AccessibleName=text};
    }
    private Label Body(string text,bool bold,Color color) {
      return new Label{Text=text,AutoSize=true,Font=new Font("Segoe UI",10f,bold?FontStyle.Bold:FontStyle.Regular),ForeColor=color,UseCompatibleTextRendering=false};
    }
    private Control Card(string title,string text) {
      var card=new TableLayoutPanel{AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,ColumnCount=1,RowCount=2,BackColor=Color.White,Padding=new Padding(14,10,14,10),Dock=DockStyle.Top};
      card.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));card.RowStyles.Add(new RowStyle(SizeType.AutoSize));card.RowStyles.Add(new RowStyle(SizeType.AutoSize));
      var h=Heading(title,11.0f);h.Margin=new Padding(0,0,0,4);h.Dock=DockStyle.Top;
      var b=Body(text,false,Ink);b.Margin=new Padding(0);b.Dock=DockStyle.Top;
      card.Controls.Add(h,0,0);card.Controls.Add(b,0,1);return card;
    }
    private TextBox PathRow(string label,string value,string accessible) {
      var lbl=Body(label,false,Ink); Add(lbl,2);
      var row=new TableLayoutPanel{AutoSize=false,Height=35,ColumnCount=2,RowCount=1,Dock=DockStyle.Top,Margin=new Padding(0)};
      row.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));row.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,125));
      var tb=new TextBox {Text=value??"",Dock=DockStyle.Fill,Margin=new Padding(0,4,8,2),AccessibleName=label,AccessibleDescription="Ruta absoluta de carpeta local NTFS"};
      var b=ActionButton("Examinar…",false);b.AccessibleName=accessible;b.Dock=DockStyle.Fill;b.Margin=new Padding(0,1,0,1);b.TabIndex=1;tb.TabIndex=0;
      row.Controls.Add(tb,0,0);row.Controls.Add(b,1,0);
      b.Click+=delegate{Choose(tb,label);};
      Add(row,7);return tb;
    }
    private Button ActionButton(string text,bool primary) {
      return new Button{Text=text,AutoSize=true,MinimumSize=new Size(114,34),Padding=new Padding(9,3,9,3),Margin=new Padding(0,2,8,2),FlatStyle=FlatStyle.Standard,
        Font=new Font("Segoe UI",10f,FontStyle.Bold),BackColor=primary?Accent:Color.White,ForeColor=primary?Color.White:Ink,UseVisualStyleBackColor=false,AccessibleName=text.Replace("&","")};
    }
    private void Choose(TextBox tb,string description) {
      using(var dlg=new FolderBrowserDialog{Description=description,ShowNewFolderButton=false}) {
        try{Paths.LocalDirectory(tb.Text,description);dlg.SelectedPath=tb.Text;}catch{}
        if(dlg.ShowDialog(this)==DialogResult.OK){tb.Text=dlg.SelectedPath;CheckPaths();}
      }
    }
    private void RefreshWrap() {
      if(tabs==null)return;
      if(Status!=null&&tabs.ClientSize.Width>100)Status.MaximumSize=new Size(tabs.ClientSize.Width-10,0);
      foreach(Panel pane in scrolls) {
      if(pane.ClientSize.Width<100||pane.Controls.Count==0)continue;
      int width=Math.Max(220,pane.ClientSize.Width-pane.Padding.Horizontal-SystemInformation.VerticalScrollBarWidth-12);
      foreach(Control c in pane.Controls[0].Controls) {
        var lbl=c as Label;
        if(lbl!=null) {var wanted=new Size(width,0);if(lbl.MaximumSize!=wanted)lbl.MaximumSize=wanted;}
        var cb=c as CheckBox;
        if(cb!=null) {var wanted=new Size(width,0);if(cb.MaximumSize!=wanted)cb.MaximumSize=wanted;}
        var card=c as TableLayoutPanel;
        if(card!=null&&card.RowCount==2)foreach(Control cc in card.Controls) {
          var l=cc as Label;if(l!=null) {var wanted=new Size(width-card.Padding.Horizontal,0);if(l.MaximumSize!=wanted)l.MaximumSize=wanted;}
        }
      }
      }
    }
    private LocalClient SelectedClient {get{return (LocalClient)ClientBox.SelectedIndex;}}
    private void UpdateHowTo(SetupPaths paths=null) {
      if(HowTo==null)return;
      bool copilot=SelectedClient==LocalClient.CopilotWorkspace;
      WorkspaceHelp.Text=copilot?
        "Copilot: elige una subcarpeta dedicada (por ejemplo Proyecto\\project), dentro de la carpeta que abrirás en VS Code. El puente solo recibe esa subcarpeta.":
        "Elige una subcarpeta dedicada con solo los materiales del proyecto. No uses Inicio, Documentos completos ni carpetas de sistema.";
      switch(SelectedClient) {
        case LocalClient.Codex:
          HowTo.Text="Codex: abre Ajustes → MCP servers (STDIO) o edita config.toml del cliente local. Añade o sustituye únicamente la tabla [mcp_servers.trazostudio]; conserva el resto del archivo. Si usas un proyecto de confianza, puedes mantenerla en su .codex\\config.toml. Reinicia el cliente y consulta /mcp. No funciona en un hilo de ejecución remoto.";
          break;
        case LocalClient.ClaudeDesktop:
          HowTo.Text="Claude Desktop: abre Ajustes → Developer → Edit Config (claude_desktop_config.json). El bloque JSON completo solo sirve para una configuración vacía; si ya tienes otros servidores, añade o sustituye únicamente \"trazostudio\" dentro de \"mcpServers\", conservando lo demás. Guarda y reinicia el cliente por completo.";
          break;
        case LocalClient.CopilotWorkspace:
          string root=paths==null?"La carpeta padre dedicada de tu proyecto":paths.CopilotRoot();
          string config=paths==null?".mcp.json en esa carpeta":Path.Combine(root,".mcp.json");
          HowTo.Text="GitHub Copilot: abre esta carpeta local en VS Code:\r\n"+root+"\r\nCrea o edita:\r\n"+config+"\r\nPega el JSON completo solo si el archivo está vacío; de lo contrario, añade o sustituye únicamente \"trazostudio\" dentro de \"mcpServers\". Conserva los demás servidores. No uses la configuración global ni .vscode/mcp.json.\r\nSelecciona el agente Copilot (no el modo antiguo Local) en un espacio de trabajo local; habilita TrazoStudio si el cliente lo solicita y respeta sus confirmaciones. Verifica una llamada real; el cliente puede limitar la longitud de respuestas o el tiempo de herramientas.";
          break;
      }
      HowTo.Text+="\r\n\r\nPara ilustrar, pide expresamente usar TrazoStudio y su protocolo artistico. Consulta trazo_status y trazo_artist; el cliente debe tener su propio generador de imagen. Sin generador, el puente prepara el encargo sin inventar una imagen. Para tus propios dibujos, importa el original y prepara el .trazo sin solicitar generacion. Para un proyecto nuevo, puedes copiar AGENTS-TRAZOSTUDIO.md (al lado de este asistente) como AGENTS.md en la raiz del espacio de trabajo; no sustituyas instrucciones existentes.";
    }
    private void InvalidateSetup() {
      if(loading||Consent==null||Status==null)return;
      ready=false;generated=null;Consent.Checked=false;OutputBox.Text="La selección ha cambiado. Comprueba las rutas y vuelve a autorizar.";
      Status.ForeColor=Soft;Status.Text="Sin comprobar • No conectado.";
      ConsentSummary.Text="Carpeta o cliente cambiados. Vuelve al paso 1 y comprueba las rutas.";
      UpdateHowTo();
      UpdateButtons();
    }
    private SetupPaths Current() {
      var paths=new SetupPaths(PackageBox.Text,BridgeBox.Text,WorkspaceBox.Text,DisableMedia.Checked);
      if(SelectedClient==LocalClient.CopilotWorkspace)paths.CopilotRoot();
      return paths;
    }
    internal bool CheckPaths() {
      generated=null;OutputBox.Text="Aún no hay configuración. Autoriza esta carpeta tras comprobar las rutas.";
      try{var selected=Current();ready=true;Status.ForeColor=Green;Status.Text="Archivos presentes y carpeta aceptada • No conectado.";
        ConsentSummary.Text="Carpeta autorizable: "+selected.Workspace+"\r\nCliente: "+ClientBox.SelectedItem.ToString()+"\r\nMedia Tools: "+(DisableMedia.Checked?"desactivadas":"verificación al iniciar");
        if(SelectedClient==LocalClient.CopilotWorkspace)
          ConsentSummary.Text+="\r\nCarpeta abierta en VS Code: "+selected.CopilotRoot()+"\r\nEl límite de TrazoStudio no limita las herramientas propias de Copilot.";
        UpdateHowTo(selected);
      }
      catch(SetupException e){ready=false;Consent.Checked=false;Status.ForeColor=Red;Status.Text="No disponible • "+e.Message;ConsentSummary.Text="Sin ruta autorizable. Vuelve al paso 1.";UpdateHowTo();}
      UpdateButtons();return ready;
    }
    private void UpdateButtons() {
      if(Generate==null||Copy==null||Consent==null)return;
      Consent.Enabled=ready; Generate.Enabled=ready&&Consent.Checked;
      Copy.Enabled=ready&&Consent.Checked&&generated!=null;
      Generate.BackColor=Generate.Enabled?Accent:Color.FromArgb(224,227,225);
      Copy.BackColor=Copy.Enabled?Accent:Color.FromArgb(224,227,225);
    }
    internal bool Prepare() {
      if(!ready||!Consent.Checked){UpdateButtons();return false;}
      try{
        var paths=Current();generated=ConfigText.Make(paths,SelectedClient);OutputBox.Text=generated;UpdateHowTo(paths);
        Status.ForeColor=Green;Status.Text="Configuración lista para copiar • No conectado.";
        UpdateButtons();return true;
      }catch(SetupException e){InvalidateSetup();Status.ForeColor=Red;Status.Text="No disponible • "+e.Message;return false;}
    }
    private void CopyConfig() {
      if(generated==null||!ready||!Consent.Checked)return;
      try{var paths=Current();if(ConfigText.Make(paths,SelectedClient)!=generated)throw new SetupException("Las rutas cambiaron; vuelve a preparar.");
        Clipboard.SetText(generated);Status.ForeColor=Green;Status.Text="Copiada • Incorpórala en tu cliente; todavía no está conectado.";
      }catch(SetupException e){InvalidateSetup();Status.ForeColor=Red;Status.Text=e.Message;}
      catch(Exception){Status.ForeColor=Red;Status.Text="No se pudo copiar. Selecciona el código y usa Ctrl+C.";}
    }
  }
  internal static class Program {
    [STAThread] public static int Main(string[] args) {
      Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
      string package=null,bridge=null,workspace=null;
#if QA
      bool qa=false;
#endif
      for(int i=0;i<args.Length;i++){
#if QA
        if(args[i]=="--selftest"){qa=true;continue;}
#endif
        if(i+1>=args.Length)return 2;
        switch(args[i]) {
          case "--package":package=args[++i];break;
          case "--bridge":bridge=args[++i];break;
          case "--workspace":workspace=args[++i];break;
          default:return 2;
        }
      }
#if QA
      if(qa)return SelfTest.Run(package,bridge,workspace);
#endif
      // A colocated authentic package/adapter can be preselected; no broad disk scanning.
      string here=AppDomain.CurrentDomain.BaseDirectory;
      if(String.IsNullOrEmpty(package)&&File.Exists(Path.Combine(here,"secure_launcher.py")))package=here;
      if(String.IsNullOrEmpty(bridge)&&File.Exists(Path.Combine(here,"server.py")))bridge=here;
      Application.Run(new SetupForm(package,bridge,workspace));return 0;
    }
  }
#if QA
  internal static class SelfTest {
    private static readonly UTF8Encoding Utf8=new UTF8Encoding(false);
    private static int count;
    private static void Pass(bool yes,string what){if(!yes)throw new Exception("FAIL "+what);count++;Console.WriteLine("PASS "+what);}
    private static void Deny(Action a,string what){try{a();}catch(SetupException){Pass(true,what);return;}throw new Exception("FAIL allowed "+what);}
    private static void Touch(string dir,string name){string path=Path.Combine(dir,name);Directory.CreateDirectory(Path.GetDirectoryName(path));File.WriteAllText(path,"onboarding fixture only, NOT executable",Utf8);}
    private static void Draw(SetupForm form,string path,int width,int height) {
      form.ShowInTaskbar=false;form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-16000,-16000);
      form.ClientSize=new Size(width,height);form.Show();Application.DoEvents();
      using(var b=new Bitmap(form.Width,form.Height)){form.DrawToBitmap(b,new Rectangle(0,0,b.Width,b.Height));b.Save(path,System.Drawing.Imaging.ImageFormat.Png);}
      form.Hide();
    }
    public static int Run(string actualPackage,string actualBridge,string actualWorkspace) {
      try {
        string stage=AppDomain.CurrentDomain.BaseDirectory;
        string qa=Path.Combine(stage,"qa-only");Directory.CreateDirectory(qa);
        string fakePackage=Path.Combine(qa,"package"); Directory.CreateDirectory(fakePackage);
        foreach(string name in new[]{"secure_launcher.py","managed_server.py","local_boundary.py","payload\\runtime\\python\\python.exe"}) Touch(fakePackage,name);
        foreach(string name in new[]{"payload\\app\\agents\\dibujante-bocetos\\runtime.lock.json","payload\\app\\scripts\\artist_runtime_manifest.py","payload\\app\\scripts\\candidate_integration.py","payload\\app\\scripts\\resolve_style_catalogs.py"}) Touch(fakePackage,name);
        string fakeBridge=Path.Combine(qa,"bridge");Directory.CreateDirectory(fakeBridge);
        foreach(string name in new[]{"server.py","native.py","workspace.py","routes.json","snapshots.py","artist.py"}) Touch(fakeBridge,name);
        string project=Path.Combine(qa,"Proyecto & café 'test'");Directory.CreateDirectory(project);
        string legacyBridge=Path.Combine(qa,"legacy-four-file-bridge");Directory.CreateDirectory(legacyBridge);
        foreach(string name in new[]{"server.py","native.py","workspace.py","routes.json"}) Touch(legacyBridge,name);
        Deny(delegate{new SetupPaths(fakePackage,legacyBridge,project,false);},"RC18 incomplete legacy four-file bridge denied");
        string rc17Bridge=Path.Combine(qa,"rc17-five-file-bridge");Directory.CreateDirectory(rc17Bridge);
        foreach(string name in new[]{"server.py","native.py","workspace.py","routes.json","snapshots.py"}) Touch(rc17Bridge,name);
        Deny(delegate{new SetupPaths(fakePackage,rc17Bridge,project,false);},"RC18 rejects old RC17 bridge");
        string artLock=Path.Combine(fakePackage,"payload\\app\\agents\\dibujante-bocetos\\runtime.lock.json");File.Delete(artLock);
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,project,false);},"RC18 rejects missing artist runtime manifest");
        Touch(fakePackage,"payload\\app\\agents\\dibujante-bocetos\\runtime.lock.json");
        var p=new SetupPaths(fakePackage,fakeBridge,project,true);
        string j=ConfigText.Make(p,LocalClient.ClaudeDesktop),t=ConfigText.Make(p,LocalClient.Codex);
        var serializer=new JavaScriptSerializer();
        var decoded=(Dictionary<string,object>)serializer.DeserializeObject(j);
        var m=(Dictionary<string,object>)decoded["mcpServers"];var server=(Dictionary<string,object>)m["trazostudio"];
        var av=(object[])server["args"];
        Pass((string)server["command"]==p.Command&&av.Select(v=>(string)v).SequenceEqual(p.Args),"JSON exact executable and argv, unicode & apostrophe");
        Pass(j.Contains("--authorize-local-agent")&&!j.Contains("Bearer")&&!j.Contains("token"),"explicit authorization, no credentials");
        Pass(p.Args.Last()=="--disable-media","media disabled flag opt-in");
        Pass(ConfigText.Make(new SetupPaths(fakePackage,fakeBridge,project,false),LocalClient.Codex).IndexOf("--disable-media")<0,"media verification default");
        File.WriteAllText(Path.Combine(qa,"QA_ONLY_Claude.json"),j,Utf8);File.WriteAllText(Path.Combine(qa,"QA_ONLY_Codex.toml"),t,Utf8);
        string cpRoot=Path.Combine(qa,"VSCode test & café");
        string cpProject=Path.Combine(cpRoot,"project");Directory.CreateDirectory(cpProject);
        var cp=new SetupPaths(fakePackage,fakeBridge,cpProject,false);
        string cj=ConfigText.Make(cp,LocalClient.CopilotWorkspace);
        var root=(Dictionary<string,object>)serializer.DeserializeObject(cj);
        var cpServers=(Dictionary<string,object>)root["mcpServers"];
        var cpServer=(Dictionary<string,object>)cpServers["trazostudio"];
        Pass(root.Count==1&&cpServers.Count==1&&cpServer.Keys.OrderBy(x=>x).SequenceEqual(new[]{"args","command","tools","type"}),"Copilot native workspace schema: only type/command/args/tools");
        Pass((string)cpServer["type"]=="stdio"&&(string)cpServer["command"]==cp.Command&&((object[])cpServer["args"]).Select(v=>(string)v).SequenceEqual(cp.Args),"Copilot exact command and argv, no cwd");
        Pass(((object[])cpServer["tools"]).SequenceEqual(new object[]{"*"})&&cj.Contains("--authorize-local-agent")&&!cj.Contains("token")&&!cj.Contains("Bearer"),"Copilot TrazoStudio tools, explicit consent, no credentials");
        Pass(cp.CopilotRoot()==cpRoot&&cp.Workspace==cpProject&&!cj.Contains("--disable-media"),"Copilot workspace root and authorized project subfolder remain distinct");
        Pass(ConfigText.Make(new SetupPaths(fakePackage,fakeBridge,cpProject,true),LocalClient.CopilotWorkspace).Contains("--disable-media"),"Copilot media opt-out");
        Deny(delegate{ConfigText.Make(p,LocalClient.CopilotWorkspace);},"Copilot parent overlapping installation/bridge denied");
        File.WriteAllText(Path.Combine(qa,"QA_ONLY_Copilot.json"),cj,Utf8);
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,Path.GetPathRoot(project),false);},"disk root denied");
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),false);},"home denied");
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,fakePackage,false);},"package overlap denied");
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,qa,false);},"ancestor of bridge/package denied");
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,@"\\host\share",false);},"UNC denied");
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,project+":stream",false);},"ADS denied");
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,project+"\\..",false);},"dot traversal denied");
        Deny(delegate{new SetupPaths(fakePackage,fakeBridge,project+"\\$"+"{VAR}",false);},"config expansion syntax denied");
        Deny(delegate{new SetupPaths(fakePackage,Path.Combine(qa,"missing"),project,false);},"missing bridge denied");
        if(Directory.Exists(Path.Combine(qa,"junction-qa")))Deny(delegate{Paths.LocalDirectory(Path.Combine(qa,"junction-qa"),"QA");},"existing local directory junction denied");
        if(File.Exists(Path.Combine(qa,"hardlink-qa.txt")))Deny(delegate{Paths.RegularFile(Path.Combine(qa,"hardlink-qa.txt"),"QA");},"existing local hardlink denied");
        using(var f=new SetupForm(fakePackage,fakeBridge,project,true)){
          Pass(f.Status.Text.Contains("No conectado")&&!f.Generate.Enabled&&!f.Copy.Enabled,"not connected before consent");
          Pass(f.ConsentSummary.Text.Contains(project)&&f.ConsentSummary.Text.Contains("Codex"),"exact authorized folder and client visible before consent");
          f.Consent.Checked=true;Pass(f.Generate.Enabled&&!f.Copy.Enabled,"consent enables prepare only");Pass(f.Prepare()&&f.Copy.Enabled,"ready emits copyable config");
          f.ClientBox.SelectedIndex=1;Pass(!f.Consent.Checked&&!f.Copy.Enabled,"client change revokes cached consent");Pass(f.CheckPaths(),"changed client rechecks");
          f.Consent.Checked=true;Pass(f.Prepare()&&f.OutputBox.Text.Contains("\"mcpServers\""),"Claude config prepared");
          f.ClientBox.SelectedIndex=2;Pass(!f.Consent.Checked&&!f.Copy.Enabled&&!f.CheckPaths(),"Copilot profile change revokes consent and rejects shared parent");
          f.WorkspaceBox.Text=cpProject;Pass(f.CheckPaths(),"Copilot dedicated workspace root accepted");
          Pass(f.ConsentSummary.Text.Contains(cpProject)&&f.ConsentSummary.Text.Contains(cpRoot)&&f.ConsentSummary.Text.Contains("Copilot"),"Copilot exact scope and host root displayed before consent");
          f.Consent.Checked=true;Pass(f.Prepare()&&f.Copy.Enabled&&f.OutputBox.Text==cj,"Copilot config prepared after consent");
          Pass(f.HowTo.Text.Contains(Path.Combine(cpRoot,".mcp.json"))&&f.HowTo.Text.Contains("No uses la configuración global"),"Copilot exact config destination, no global setup");
          Pass(f.HowTo.Text.Contains("trazo_artist")&&f.HowTo.Text.Contains("su propio generador"),"Artist workflow and host generator distinction visible");
          f.Consent.Checked=false;Pass(!f.Copy.Enabled&&!f.OutputBox.Text.Contains("mcpServers"),"Copilot revoke clears cached configuration");
          f.WorkspaceBox.Text=cpProject+"\\missing";Pass(!f.Copy.Enabled&&!f.CheckPaths(),"invalid folder blocks copy");
          f.WorkspaceBox.Text=cpProject;Pass(f.CheckPaths(),"valid folder restored");
          Pass(f.PackageBox.AccessibleName.Length>0&&f.WorkspaceBox.AccessibleName.Length>0&&f.ClientBox.AccessibleName.Length>0&&f.OutputBox.AccessibleName.Length>0,"accessible field names");
          Pass(f.PackageBox.TabStop&&f.WorkspaceBox.TabStop&&f.ClientBox.TabStop&&f.Consent.TabStop,"keyboard focusable controls");
          f.ShowStep(0);f.ShowInTaskbar=false;f.StartPosition=FormStartPosition.Manual;f.Location=new Point(-16000,-16000);f.Show();Application.DoEvents();
          f.PackageBox.Select();Pass(f.SelectNextControl(f.PackageBox,true,true,true,true),"native tab traversal finds next focus target");f.Hide();
        }
        if(!String.IsNullOrWhiteSpace(actualPackage)&&!String.IsNullOrWhiteSpace(actualBridge)&&!String.IsNullOrWhiteSpace(actualWorkspace)) {
          using(var first=new SetupForm(actualPackage,actualBridge,null,true)){
            Pass(!first.Generate.Enabled&&!first.Copy.Enabled&&first.Status.Text.Contains("No disponible"),"actual first launch requires choosing project");
            Draw(first,Path.Combine(qa,"onboarding-first-launch-100.png"),880,730);
          }
          using(var f=new SetupForm(actualPackage,actualBridge,actualWorkspace,true)){
            bool files=f.CheckPaths();Console.WriteLine(files?"ACTUAL_PACKAGE_FILE_CHECK_PASS (not native startup)":"ACTUAL_BACKEND_UNAVAILABLE "+f.Status.Text);
            if(!File.Exists(Path.Combine(actualBridge,"snapshots.py"))||!File.Exists(Path.Combine(actualBridge,"artist.py"))) {
              Pass(!files&&!f.Generate.Enabled&&!f.Copy.Enabled,"actual incomplete old bridge denied; no config generated");
            } else {
              Pass(files,"actual RC18 required runtime inventory checked");
            }
            f.ShowStep(0);Draw(f,Path.Combine(qa,"onboarding-start-100.png"),880,730);
            if(files){
              f.ShowStep(1);Draw(f,Path.Combine(qa,"onboarding-consent-100.png"),880,730);
              f.Consent.Checked=true;Pass(f.Prepare(),"actual backend config generated");
              File.WriteAllText(Path.Combine(qa,"actual-codex.toml"),f.OutputBox.Text,Utf8);
              f.ShowStep(2);Draw(f,Path.Combine(qa,"onboarding-ready-100.png"),880,730);
              f.ClientBox.SelectedIndex=1;Pass(f.CheckPaths(),"actual Claude config check");f.Consent.Checked=true;Pass(f.Prepare(),"actual Claude config generated");
              File.WriteAllText(Path.Combine(qa,"actual-claude.json"),f.OutputBox.Text,Utf8);
              f.ShowStep(2);Draw(f,Path.Combine(qa,"onboarding-claude-100.png"),780,730);
              f.Consent.Checked=false;Pass(!f.Copy.Enabled&&!f.OutputBox.Text.Contains("mcpServers"),"withdraw consent clears cached output");
              f.ClientBox.SelectedIndex=2;Pass(f.CheckPaths(),"actual Copilot config check");
              f.ShowStep(0);Draw(f,Path.Combine(qa,"onboarding-copilot-start-100.png"),880,730);
              f.ShowStep(1);Draw(f,Path.Combine(qa,"onboarding-copilot-consent-100.png"),880,730);
              f.Consent.Checked=true;Pass(f.Prepare(),"actual Copilot config generated");
              File.WriteAllText(Path.Combine(qa,"actual-copilot.json"),f.OutputBox.Text,Utf8);
              f.ShowStep(2);Draw(f,Path.Combine(qa,"onboarding-copilot-ready-100.png"),880,730);
              Pass(f.HowTo.Text.Contains(Path.Combine(Path.GetDirectoryName(actualWorkspace),".mcp.json")),"actual Copilot file destination visible");
              f.Font=new Font("Segoe UI",13f);f.ShowStep(0);
              Draw(f,Path.Combine(qa,"onboarding-font-scaled-130.png"),700,730);
            }
          }
        }
        Console.WriteLine("ONBOARDING_SELFTEST_PASS "+count+" checks. No client settings touched; no engine launched.");return 0;
      }catch(Exception e){Console.WriteLine("ONBOARDING_SELFTEST_FAIL "+e.Message);return 1;}
    }
  }
#endif
}
