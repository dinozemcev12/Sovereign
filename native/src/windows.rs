use crate::{
    borders::Borders,
    civic::Civic,
    crisis::{CrisisManager, Decision, Demand, Resolution},
    diplomacy::Diplomacy,
    economy_view::EconomyView,
    investment::InvestmentSites,
    locale,
    objectives::Objectives,
    placements::Placements,
    politics::Politics,
    sim::{self, State},
    terrain,
    territory::Territory,
    world::{self, City, Country, CountryIndex, Point as MapPoint},
};
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, VecDeque},
    ffi::c_void,
    os::windows::ffi::{OsStrExt, OsStringExt},
    path::{Path, PathBuf},
    ptr::{null, null_mut},
    time::Instant,
};

type Handle = *mut c_void;
type Hwnd = Handle;
type Hdc = Handle;
type Wparam = usize;
type Lparam = isize;
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Pt {
    x: i32,
    y: i32,
}
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}
#[repr(C)]
struct Msg {
    hwnd: Hwnd,
    message: u32,
    wparam: Wparam,
    lparam: Lparam,
    time: u32,
    pt: Pt,
    private: u32,
}
#[repr(C)]
struct MinMaxInfo {
    reserved: Pt,
    max_size: Pt,
    max_position: Pt,
    min_track: Pt,
    max_track: Pt,
}
#[repr(C)]
struct WndClass {
    style: u32,
    proc: Option<unsafe extern "system" fn(Hwnd, u32, Wparam, Lparam) -> isize>,
    cls_extra: i32,
    wnd_extra: i32,
    instance: Handle,
    icon: Handle,
    cursor: Handle,
    background: Handle,
    menu: *const u16,
    name: *const u16,
}
#[repr(C)]
struct OpenFileNameW {
    struct_size: u32,
    owner: Hwnd,
    instance: Handle,
    filter: *const u16,
    custom_filter: *mut u16,
    max_custom_filter: u32,
    filter_index: u32,
    file: *mut u16,
    max_file: u32,
    file_title: *mut u16,
    max_file_title: u32,
    initial_dir: *const u16,
    title: *const u16,
    flags: u32,
    file_offset: u16,
    file_extension: u16,
    default_extension: *const u16,
    custom_data: isize,
    hook: Handle,
    template_name: *const u16,
    reserved: Handle,
    reserved_value: u32,
    extended_flags: u32,
}
#[repr(C)]
struct Paint {
    dc: Hdc,
    erase: i32,
    rect: Rect,
    restore: i32,
    inc_update: i32,
    reserved: [u8; 32],
}
#[repr(C)]
struct GdiInput {
    version: u32,
    callback: Handle,
    no_thread: i32,
    no_codecs: i32,
}
#[link(name = "user32")]
extern "system" {
    fn RegisterClassW(c: *const WndClass) -> u16;
    fn CreateWindowExW(
        ex: u32,
        cls: *const u16,
        title: *const u16,
        style: u32,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        parent: Hwnd,
        menu: Handle,
        instance: Handle,
        param: Handle,
    ) -> Hwnd;
    fn DefWindowProcW(h: Hwnd, m: u32, w: Wparam, l: Lparam) -> isize;
    fn ShowWindow(h: Hwnd, cmd: i32) -> i32;
    fn GetMessageW(m: *mut Msg, h: Hwnd, min: u32, max: u32) -> i32;
    fn TranslateMessage(m: *const Msg) -> i32;
    fn DispatchMessageW(m: *const Msg) -> isize;
    fn PostQuitMessage(code: i32);
    fn BeginPaint(h: Hwnd, p: *mut Paint) -> Hdc;
    fn EndPaint(h: Hwnd, p: *const Paint) -> i32;
    fn GetClientRect(h: Hwnd, r: *mut Rect) -> i32;
    fn InvalidateRect(h: Hwnd, r: *const Rect, erase: i32) -> i32;
    fn SetTimer(h: Hwnd, id: usize, ms: u32, cb: Handle) -> usize;
    fn SetCapture(h: Hwnd) -> Hwnd;
    fn ReleaseCapture() -> i32;
    fn ScreenToClient(h: Hwnd, p: *mut Pt) -> i32;
    fn FillRect(dc: Hdc, r: *const Rect, b: Handle) -> i32;
    fn LoadCursorW(h: Handle, name: *const u16) -> Handle;
    fn GetDC(h: Hwnd) -> Hdc;
    fn ReleaseDC(h: Hwnd, dc: Hdc) -> i32;
    fn DestroyWindow(h: Hwnd) -> i32;
}
#[link(name = "comdlg32")]
extern "system" {
    fn GetOpenFileNameW(options: *mut OpenFileNameW) -> i32;
}
#[link(name = "gdi32")]
extern "system" {
    fn CreateCompatibleDC(dc: Hdc) -> Hdc;
    fn DeleteDC(dc: Hdc) -> i32;
    fn CreateCompatibleBitmap(dc: Hdc, w: i32, h: i32) -> Handle;
    fn SelectObject(dc: Hdc, obj: Handle) -> Handle;
    fn DeleteObject(obj: Handle) -> i32;
    fn SetPixel(dc: Hdc, x: i32, y: i32, color: u32) -> u32;
    fn CreateSolidBrush(color: u32) -> Handle;
    fn CreatePen(style: i32, width: i32, color: u32) -> Handle;
    fn PolyPolygon(dc: Hdc, pts: *const Pt, counts: *const i32, n: i32) -> i32;
    fn SetPolyFillMode(dc: Hdc, mode: i32) -> i32;
    fn SetTextColor(dc: Hdc, color: u32) -> u32;
    fn SetBkMode(dc: Hdc, mode: i32) -> i32;
    fn TextOutW(dc: Hdc, x: i32, y: i32, s: *const u16, len: i32) -> i32;
    fn GetTextExtentPoint32W(dc: Hdc, s: *const u16, len: i32, size: *mut Pt) -> i32;
    fn CreateFontW(
        height: i32,
        width: i32,
        esc: i32,
        orient: i32,
        weight: i32,
        italic: u32,
        underline: u32,
        strike: u32,
        charset: u32,
        out: u32,
        clip: u32,
        quality: u32,
        pitch: u32,
        face: *const u16,
    ) -> Handle;
    fn BitBlt(
        dst: Hdc,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        src: Hdc,
        sx: i32,
        sy: i32,
        rop: u32,
    ) -> i32;
    fn StretchBlt(
        dst: Hdc,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        src: Hdc,
        sx: i32,
        sy: i32,
        sw: i32,
        sh: i32,
        rop: u32,
    ) -> i32;
    fn SetStretchBltMode(dc: Hdc, mode: i32) -> i32;
    fn Ellipse(dc: Hdc, l: i32, t: i32, r: i32, b: i32) -> i32;
    fn BeginPath(dc: Hdc) -> i32;
    fn EndPath(dc: Hdc) -> i32;
    fn CloseFigure(dc: Hdc) -> i32;
    fn MoveToEx(dc: Hdc, x: i32, y: i32, old: *mut Pt) -> i32;
    fn LineTo(dc: Hdc, x: i32, y: i32) -> i32;
    fn SaveDC(dc: Hdc) -> i32;
    fn RestoreDC(dc: Hdc, saved: i32) -> i32;
    fn IntersectClipRect(dc: Hdc, left: i32, top: i32, right: i32, bottom: i32) -> i32;
    fn ScrollDC(
        dc: Hdc,
        dx: i32,
        dy: i32,
        scroll: *const Rect,
        clip: *const Rect,
        update: Handle,
        update_rect: *mut Rect,
    ) -> i32;
    fn CreateRectRgn(left: i32, top: i32, right: i32, bottom: i32) -> Handle;
    fn SelectClipRgn(dc: Hdc, region: Handle) -> i32;
    fn RoundRect(dc: Hdc, left: i32, top: i32, right: i32, bottom: i32, ew: i32, eh: i32) -> i32;
    fn SelectClipPath(dc: Hdc, mode: i32) -> i32;
    fn GetDIBits(
        dc: Hdc,
        bitmap: Handle,
        start: u32,
        lines: u32,
        bits: Handle,
        info: Handle,
        usage: u32,
    ) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> Handle;
}
#[repr(C)]
#[derive(Clone, Copy)]
struct Blend {
    op: u8,
    flags: u8,
    alpha: u8,
    format: u8,
}
#[link(name = "msimg32")]
extern "system" {
    fn AlphaBlend(
        dst: Hdc,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        src: Hdc,
        sx: i32,
        sy: i32,
        sw: i32,
        sh: i32,
        blend: Blend,
    ) -> i32;
}
#[link(name = "gdiplus")]
extern "system" {
    fn GdiplusStartup(token: *mut usize, input: *const GdiInput, output: Handle) -> i32;
    fn GdiplusShutdown(token: usize);
    fn GdipLoadImageFromFile(path: *const u16, image: *mut Handle) -> i32;
    fn GdipDisposeImage(image: Handle) -> i32;
    fn GdipCreateFromHDC(dc: Hdc, g: *mut Handle) -> i32;
    fn GdipDeleteGraphics(g: Handle) -> i32;
    fn GdipSetInterpolationMode(g: Handle, mode: i32) -> i32;
    fn GdipDrawImageRectI(g: Handle, img: Handle, x: i32, y: i32, w: i32, h: i32) -> i32;
    fn GdipDrawImageRectRect(
        g: Handle,
        img: Handle,
        x: f32,
        y: f32,
        w: f32,
        h: f32,
        sx: f32,
        sy: f32,
        sw: f32,
        sh: f32,
        unit: i32,
        attrs: Handle,
        cb: Handle,
        data: Handle,
    ) -> i32;
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn pathwide(p: &Path) -> Vec<u16> {
    p.as_os_str().encode_wide().chain(Some(0)).collect()
}
fn choose_web_save() -> Option<PathBuf> {
    let filter = wide("Sovereign JSON save (*.json)\0*.json\0All files (*.*)\0*.*\0");
    let title = wide("Import Sovereign web save");
    let mut file = vec![0u16; 32_768];
    let mut options: OpenFileNameW = unsafe { std::mem::zeroed() };
    options.struct_size = std::mem::size_of::<OpenFileNameW>() as u32;
    options.filter = filter.as_ptr();
    options.file = file.as_mut_ptr();
    options.max_file = file.len() as u32;
    options.title = title.as_ptr();
    options.flags = 0x0000_1000 | 0x0000_0800;
    if unsafe { GetOpenFileNameW(&mut options) } == 0 {
        return None;
    }
    let end = file.iter().position(|&unit| unit == 0)?;
    Some(PathBuf::from(std::ffi::OsString::from_wide(&file[..end])))
}
fn rgb(r: u32, g: u32, b: u32) -> u32 {
    r | (g << 8) | (b << 16)
}
unsafe fn boxfill(dc: Hdc, r: Rect, color: u32) {
    let b = CreateSolidBrush(color);
    FillRect(dc, &r, b);
    DeleteObject(b);
}
unsafe fn rounded(dc: Hdc, r: Rect, color: u32) {
    let brush = CreateSolidBrush(color);
    let pen = CreatePen(0, 1, color);
    let old_brush = SelectObject(dc, brush);
    let old_pen = SelectObject(dc, pen);
    RoundRect(dc, r.left, r.top, r.right, r.bottom, 12, 12);
    SelectObject(dc, old_pen);
    SelectObject(dc, old_brush);
    DeleteObject(pen);
    DeleteObject(brush);
}
thread_local! { static ENGLISH:Cell<bool> = const { Cell::new(false) }; }
fn english() -> bool {
    ENGLISH.with(Cell::get)
}
fn toggle_language() {
    let value = !english();
    ENGLISH.with(|v| v.set(value));
    let _ = std::fs::write("sovereign-language.txt", if value { "en" } else { "ru" });
}
fn country_label(c: &Country) -> &str {
    locale::country_name(&c.name, &c.name_ru, english())
}
fn city_label(c: &City) -> &str {
    locale::country_name(&c.name_en, &c.name, english())
}
unsafe fn text(dc: Hdc, x: i32, y: i32, s: &str, color: u32) {
    let translated = locale::translate(s, english());
    let w = wide(&translated);
    SetTextColor(dc, color);
    TextOutW(dc, x, y, w.as_ptr(), (w.len() - 1) as i32);
}
unsafe fn image(p: &Path) -> Handle {
    let mut img = null_mut();
    if GdipLoadImageFromFile(pathwide(p).as_ptr(), &mut img) != 0 {
        null_mut()
    } else {
        img
    }
}
struct TransferDraft {
    from: usize,
    to: usize,
    base: Option<usize>,
    points: Vec<MapPoint>,
}
#[derive(Clone, Copy)]
enum PanelAction {
    Play,
    Party(usize),
    Build(usize),
    Law(u8, bool),
    Boost,
    Referendum,
    Raid,
    Demolish(usize),
    Diplomacy(usize),
}
#[derive(Clone, Copy)]
struct PanelBar {
    value: f64,
    color: u32,
    centered: bool,
}
struct PanelRow {
    title: String,
    detail: String,
    secondary: Option<String>,
    footnote: Option<String>,
    footnote2: Option<String>,
    bar: Option<PanelBar>,
    action: Option<PanelAction>,
    portrait: Option<usize>,
    height: i32,
}

fn law_effect_lines(manpower: bool, tier: u8, english: bool) -> (String, String) {
    let index = tier.saturating_sub(1).min(4) as usize;
    let (income, stability, support, reserve, points) = if manpower {
        (
            [0., -5., -10., -15., -20.][index],
            [3., 0., -3., -6., -12.][index],
            [2., -1., -3., -6., -10.][index],
            [0.5, 1.5, 3., 4.5, 6.5][index],
            [0., 0., 0.05, 0.05, -0.1][index],
        )
    } else {
        (
            [25., 10., 5., -15., -30.][index],
            [4., 2., 1., -4., -8.][index],
            [2., 3., 1., 3., -6.][index],
            if index == 4 { 1.5 } else { 0. },
            [0.1, 0., 0.05, -0.05, -0.1][index],
        )
    };
    let mut effects = Vec::with_capacity(3);
    let mut rates = Vec::with_capacity(2);
    if income != 0. {
        effects.push(format!(
            "{} {income:+.0}%",
            if english { "Income" } else { "Доход" }
        ));
    }
    if stability != 0. {
        effects.push(format!(
            "{} {stability:+.0}%",
            if english { "Stability" } else { "Стаб." }
        ));
    }
    if support != 0. {
        effects.push(format!(
            "{} {support:+.0}%",
            if english { "Support" } else { "Подд." }
        ));
    }
    if reserve != 0. {
        rates.push(format!(
            "{} {reserve:+.1}/{}",
            if english {
                "Manpower"
            } else {
                "Призывники"
            },
            if english { "h" } else { "ч" }
        ));
    }
    if points != 0. {
        rates.push(format!(
            "{} {points:+.2}/{}",
            if english { "PP" } else { "ПО" },
            if english { "h" } else { "ч" }
        ));
    }
    (effects.join(" · "), rates.join(" · "))
}

#[derive(Clone, Copy)]
struct PanelLayout {
    left: i32,
    right: i32,
    top: i32,
    bottom: i32,
    body: i32,
}
impl PanelLayout {
    fn contains(self, p: Pt) -> bool {
        p.x >= self.left && p.x < self.right && p.y >= self.top && p.y < self.bottom
    }
    fn row(self, y: i32, height: i32) -> Rect {
        Rect {
            left: self.left + 12,
            top: self.body + y,
            right: self.right - 12,
            bottom: self.body + y + height,
        }
    }
}
struct App {
    menu: bool,
    countries: Vec<Country>,
    country_index: CountryIndex,
    cities: Vec<City>,
    states: Vec<State>,
    selected: Option<usize>,
    player: Option<usize>,
    diplomacy: Diplomacy,
    borders: Borders,
    politics: Vec<Politics>,
    placements: Placements,
    territory: Territory,
    crises: CrisisManager,
    objectives: Option<Objectives>,
    archived_objectives: Vec<Objectives>,
    civic: Vec<Civic>,
    civic_defaults: Vec<Civic>,
    investment_sites: InvestmentSites,
    city_populations: Vec<u64>,
    city_owners: Vec<Option<usize>>,
    city_draw_order: Vec<usize>,
    country_label_order: Vec<usize>,
    map_dirty: bool,
    map_content_dirty: bool,
    map_render_center: MapPoint,
    map_render_scale: f32,
    show_overview: bool,
    overview_tab: usize,
    overview_party: usize,
    panel_expanded: bool,
    panel_width: f32,
    panel_scroll: i32,
    leader_image: Handle,
    leader_image_id: Option<usize>,
    leader_root: PathBuf,
    flag_image: Handle,
    flag_image_id: Option<&'static str>,
    flag_root: PathBuf,
    hud_flag_image: Handle,
    hud_flag_image_id: Option<&'static str>,
    show_objectives: bool,
    show_crises: bool,
    active_crisis: Option<u64>,
    transfer: Option<TransferDraft>,
    pending_build: Option<usize>,
    inspect_city: Option<usize>,
    city_build_mode: bool,
    show_politics: bool,
    show_economy: bool,
    show_manpower: bool,
    map_mode: u8,
    hover: Option<usize>,
    width: i32,
    height: i32,
    center: MapPoint,
    target_center: MapPoint,
    scale: f32,
    target_scale: f32,
    drag: Option<(Pt, MapPoint)>,
    hours: u64,
    speed: usize,
    paused: bool,
    fraction: f64,
    last: Instant,
    last_objective_update: Instant,
    backbuffer_dc: Hdc,
    backbuffer_bitmap: Handle,
    backbuffer_old: Handle,
    backbuffer_width: i32,
    backbuffer_height: i32,
    map_dc: Hdc,
    map_bitmap: Handle,
    map_old: Handle,
    map_width: i32,
    map_height: i32,
    font: Handle,
    base: Handle,
    tiles: HashMap<(i32, i32, i32), Handle>,
    tile_usage: HashMap<(i32, i32, i32), u64>,
    tile_clock: u64,
    tile_root: PathBuf,
    save_path: PathBuf,
    last_autosave: Instant,
    status: String,
    feed: VecDeque<(Instant, String)>,
}
thread_local! { static APP:RefCell<Option<App>> = const { RefCell::new(None) }; }
fn grouped_number(n: u64) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(' ');
        }
        out.push(ch);
    }
    out
}

fn party_color(id: usize) -> u32 {
    [
        rgb(217, 83, 79),
        rgb(224, 108, 117),
        rgb(229, 192, 123),
        rgb(198, 120, 221),
        rgb(97, 175, 239),
        rgb(152, 195, 121),
    ]
    .get(id)
    .copied()
    .unwrap_or(rgb(160, 165, 175))
}

fn hsl_rgb(hue: f64, saturation: f64, lightness: f64) -> u32 {
    let chroma = (1. - (2. * lightness - 1.).abs()) * saturation;
    let sector = (hue / 60.).rem_euclid(6.);
    let x = chroma * (1. - (sector.rem_euclid(2.) - 1.).abs());
    let (r, g, b) = match sector as u8 {
        0 => (chroma, x, 0.),
        1 => (x, chroma, 0.),
        2 => (0., chroma, x),
        3 => (0., x, chroma),
        4 => (x, 0., chroma),
        _ => (chroma, 0., x),
    };
    let m = lightness - chroma / 2.;
    rgb(
        ((r + m) * 255.).round() as u32,
        ((g + m) * 255.).round() as u32,
        ((b + m) * 255.).round() as u32,
    )
}

fn country_color(id: &str) -> u32 {
    let mut hash = 0i32;
    for unit in id.encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(unit as i32);
    }
    let hash = hash as i64;
    let magnitude = hash.abs();
    hsl_rgb(
        (magnitude % 360) as f64,
        (45 + ((hash * 7).abs() % 30)) as f64 / 100.,
        (35 + ((hash * 13).abs() % 20)) as f64 / 100.,
    )
}

impl App {
    fn invalidate_map(&mut self) {
        self.map_dirty = true;
        self.map_content_dirty = true;
    }

    fn base_at(&self, point: MapPoint) -> Option<usize> {
        self.country_index.country_at(&self.countries, point)
    }
    fn owner_at(&self, territory: &Territory, point: MapPoint) -> Option<usize> {
        let base = self.base_at(point)?;
        territory.owner_in_known_base(base, point)
    }
    fn notify(&mut self, message: &str) {
        self.status = message.into();
        self.feed.push_front((Instant::now(), message.into()));
        self.feed.truncate(4);
    }
    fn open_overview(&mut self) {
        if let Some(i) = self.selected.or(self.player) {
            self.selected = Some(i);
            self.show_overview = true;
            self.overview_tab = 0;
            self.overview_party = self.politics[i]
                .parties
                .iter()
                .position(|p| p.id == self.politics[i].ruling_id)
                .unwrap_or(0);
            self.invalidate_map();
        }
    }

    fn open_player_tab(&mut self, tab: usize) {
        let Some(player) = self.player else { return };
        self.selected = Some(player);
        self.invalidate_map();
        self.show_overview = true;
        self.overview_tab = tab;
        self.panel_scroll = 0;
        self.show_objectives = false;
        self.show_crises = false;
        self.show_politics = false;
        self.show_economy = false;
        self.inspect_city = None;
        self.pending_build = None;
        self.overview_party = self.politics[player]
            .parties
            .iter()
            .position(|p| p.id == self.politics[player].ruling_id)
            .unwrap_or(0);
        self.status.clear();
    }

    fn panel_layout(&self) -> PanelLayout {
        let width = self.panel_width.round().clamp(280., self.width as f32) as i32;
        PanelLayout {
            left: self.width - width,
            right: self.width,
            top: 40,
            bottom: self.height - 29,
            body: 140,
        }
    }
    fn panel_tabs(&self, i: usize) -> Vec<&'static str> {
        if self.player == Some(i) {
            if english() {
                if self.panel_width >= 400. {
                    vec!["Overview", "Politics", "Laws", "Economy"]
                } else {
                    vec!["View", "Pol.", "Laws", "Eco."]
                }
            } else if self.panel_width >= 400. {
                vec!["Обзор", "Политика", "Законы", "Экономика"]
            } else {
                vec!["Обзор", "Полит.", "Законы", "Эконом."]
            }
        } else if self.player.is_some() {
            if english() {
                vec!["Overview", "Diplomacy"]
            } else {
                vec!["Обзор", "Дипломатия"]
            }
        } else {
            if english() {
                vec!["Overview"]
            } else {
                vec!["Обзор"]
            }
        }
    }
    fn daily_income(&self, i: usize) -> f64 {
        self.states[i].income_with_city_bonus(
            self.diplomacy.income_modifier(&self.countries[i].id) as f64
                + self.politics[i].income_modifier(),
            self.city_bonus(i),
        )
    }
    unsafe fn portrait(&mut self, dc: Hdc, id: Option<usize>, x: i32, y: i32, w: i32, h: i32) {
        if self.leader_image_id != id {
            if !self.leader_image.is_null() {
                GdipDisposeImage(self.leader_image);
            }
            self.leader_image = id
                .map(|n| image(&self.leader_root.join(format!("{n}.jpg"))))
                .unwrap_or(null_mut());
            self.leader_image_id = id;
        }
        boxfill(
            dc,
            Rect {
                left: x,
                top: y,
                right: x + w,
                bottom: y + h,
            },
            rgb(39, 58, 68),
        );
        if self.leader_image.is_null() {
            return;
        }
        let mut graphics = null_mut();
        if GdipCreateFromHDC(dc, &mut graphics) == 0 {
            GdipSetInterpolationMode(graphics, 7);
            GdipDrawImageRectI(graphics, self.leader_image, x, y, w, h);
            GdipDeleteGraphics(graphics);
        }
    }
    unsafe fn flag(&mut self, dc: Hdc, country: usize, x: i32, y: i32) {
        let id = crate::sorted_flags::flag(&self.countries[country].id)
            .or_else(|| crate::flags_data::flag(&self.countries[country].id));
        if self.flag_image_id != id {
            if !self.flag_image.is_null() {
                GdipDisposeImage(self.flag_image);
            }
            self.flag_image = id
                .map(|n| image(&self.flag_root.join(format!("{n}.png"))))
                .unwrap_or(null_mut());
            self.flag_image_id = id;
        }
        if self.flag_image.is_null() {
            return;
        }
        let mut graphics = null_mut();
        if GdipCreateFromHDC(dc, &mut graphics) == 0 {
            GdipDrawImageRectI(graphics, self.flag_image, x, y, 38, 25);
            GdipDeleteGraphics(graphics);
        }
    }
    unsafe fn draw_country_hud(&mut self, dc: Hdc) {
        let Some(i) = self.player else { return };
        let state = &self.states[i];
        let left = 10;
        let top = 49;
        let right = 286;
        let bottom = 181;
        rounded(
            dc,
            Rect {
                left,
                top,
                right,
                bottom,
            },
            rgb(23, 25, 31),
        );
        let id = crate::sorted_flags::flag(&self.countries[i].id)
            .or_else(|| crate::flags_data::flag(&self.countries[i].id));
        if self.hud_flag_image_id != id {
            if !self.hud_flag_image.is_null() {
                GdipDisposeImage(self.hud_flag_image);
            }
            self.hud_flag_image = id
                .map(|n| image(&self.flag_root.join(format!("{n}.png"))))
                .unwrap_or(null_mut());
            self.hud_flag_image_id = id;
        }
        if !self.hud_flag_image.is_null() {
            let mut graphics = null_mut();
            if GdipCreateFromHDC(dc, &mut graphics) == 0 {
                GdipDrawImageRectI(graphics, self.hud_flag_image, 20, 58, 38, 25);
                GdipDeleteGraphics(graphics);
            }
        }
        let gold = rgb(214, 181, 109);
        let fg = rgb(232, 234, 239);
        let muted = rgb(166, 171, 183);
        text(dc, 68, 56, country_label(&self.countries[i]), gold);
        text(dc, 20, 91, "Очки:", muted);
        text(
            dc,
            73,
            91,
            &format!(
                "{:.0} ({:+.2}/ч)",
                state.points,
                state.point_rate() + self.politics[i].point_modifier()
            ),
            fg,
        );
        text(
            dc,
            20,
            113,
            &format!("Стабильность: {:.0}%", state.stability),
            fg,
        );
        text(
            dc,
            20,
            137,
            &format!("Поддержка: {:.0}%", state.support),
            fg,
        );
        text(
            dc,
            20,
            161,
            &format!("Призывники: {:.0}", state.manpower),
            muted,
        );

        let income_left = 296;
        let income_right = 548;
        if income_right < self.width - self.panel_width.round() as i32 {
            rounded(
                dc,
                Rect {
                    left: income_left,
                    top,
                    right: income_right,
                    bottom,
                },
                rgb(23, 25, 31),
            );
            let law = [0., 25., 10., 5., -15., -30.]
                .get(state.economy_tier as usize)
                .copied()
                .unwrap_or(0.)
                + [0., 0., -5., -10., -15., -20.]
                    .get(state.manpower_tier as usize)
                    .copied()
                    .unwrap_or(0.);
            text(dc, 308, 57, "Казна:", muted);
            text(dc, 395, 57, &format!("{:.2} млн", state.treasury / 1e6), fg);
            text(dc, 308, 81, "Доход в день:", muted);
            text(
                dc,
                415,
                81,
                &format!("{:+.2} млн", self.daily_income(i) / 1e6),
                if self.daily_income(i) >= 0. {
                    rgb(152, 195, 121)
                } else {
                    rgb(224, 108, 117)
                },
            );
            text(dc, 308, 108, "Законы:", muted);
            text(dc, 370, 108, &format!("{law:+.0}%"), fg);
            text(dc, 415, 108, "Партия:", muted);
            text(
                dc,
                485,
                108,
                &format!("{:+.0}%", self.politics[i].income_modifier()),
                fg,
            );
            text(dc, 308, 137, "Города:", muted);
            text(
                dc,
                390,
                137,
                &format!("{:.2} млн/д", self.city_bonus(i) / 1e6),
                fg,
            );
        }
    }

    fn panel_rows(&self, i: usize) -> Vec<PanelRow> {
        let mut rows = Vec::new();
        let row = |title: &str, detail: String, action| PanelRow {
            title: title.into(),
            detail,
            secondary: None,
            footnote: None,
            footnote2: None,
            bar: None,
            action,
            portrait: None,
            height: 62,
        };
        let s = &self.states[i];
        let politics = &self.politics[i];
        let tab = if self.player == Some(i) {
            [0, 2, 5, 1].get(self.overview_tab).copied().unwrap_or(0)
        } else if self.player.is_some() && self.overview_tab == 1 {
            3
        } else {
            0
        };
        if self.player.is_none() {
            rows.push(row(
                "Играть за эту страну",
                String::new(),
                Some(PanelAction::Play),
            ));
        }
        match tab {
            0 => {
                if let Some(ruler) =
                    politics.ruler_info(&self.countries[i].id, s.stability, s.support)
                {
                    let mut r = row(
                        &ruler.leader.name,
                        format!("Лидер · лояльность {}%", ruler.loyalty),
                        None,
                    );
                    r.portrait = ruler.leader.portrait;
                    r.height = 88;
                    r.secondary = Some(format!("Поддержка партии: {:.1}%", ruler.popularity));
                    rows.push(r);
                }
                rows.push(row(
                    "Население",
                    grouped_number(self.city_populations[i]),
                    None,
                ));
                rows.push(row(
                    "Экономика",
                    format!("{:.2} млн / день", self.daily_income(i) / 1_000_000.),
                    None,
                ));
                rows.push(row("Стабильность", format!("{:.0}%", s.stability), None));
                let party = politics.parties.iter().find(|p| p.id == politics.ruling_id);
                if let Some(p) = party {
                    rows.push(row(
                        "Политический строй",
                        crate::profiles::IDEOLOGIES[p.id].into(),
                        None,
                    ));
                }
                let relation = self.player.filter(|&p| p != i).map(|p| {
                    self.diplomacy
                        .relation(&self.countries[p].id, &self.countries[i].id)
                });
                rows.push(row(
                    "Отношения",
                    relation.map_or_else(|| "—".into(), |v| format!("{v:+.0}")),
                    None,
                ));
                if let Some(p) = party {
                    rows.push(row("Политический курс", String::new(), None));
                    let endpoints = if english() {
                        [
                            "Authoritarianism → Democracy",
                            "Socialism → Capitalism",
                            "Militarism → Pacifism",
                            "Globalism → Nationalism",
                        ]
                    } else {
                        [
                            "Авторитаризм → Демократия",
                            "Социализм → Капитализм",
                            "Милитаризм → Пацифизм",
                            "Глобализм → Национализм",
                        ]
                    };
                    for ((label, value), endpoints) in [
                        "Авторитаризм / Демократия",
                        "Левые / Правые",
                        "Милитаризм / Пацифизм",
                        "Глобализм / Национализм",
                    ]
                    .iter()
                    .zip(crate::profiles::AXES[p.id])
                    .zip(endpoints)
                    {
                        let mut r = row(label, format!("{value:+}"), None);
                        r.secondary = Some(endpoints.into());
                        r.height = 96;
                        r.bar = Some(PanelBar {
                            value: value as f64,
                            color: if value < 0 {
                                rgb(217, 83, 79)
                            } else {
                                rgb(152, 195, 121)
                            },
                            centered: true,
                        });
                        rows.push(r);
                    }
                    rows.push(row("Поддержка партий", String::new(), None));
                    for candidate in &politics.parties {
                        let mut r = row(
                            &format!(
                                "{}{}",
                                candidate.name,
                                if candidate.id == politics.ruling_id {
                                    " · Правящая"
                                } else {
                                    ""
                                }
                            ),
                            format!("{:.1}%", candidate.support),
                            None,
                        );
                        if let Some(leader) =
                            politics.party_leader(&self.countries[i].id, candidate.id)
                        {
                            r.secondary = Some(format!(
                                "{}: {}",
                                locale::translate("Лидер", english()),
                                leader.name
                            ));
                        }
                        r.height = 96;
                        r.bar = Some(PanelBar {
                            value: candidate.support,
                            color: party_color(candidate.id),
                            centered: false,
                        });
                        rows.push(r);
                    }
                }
            }
            1 => {
                rows.push(row(
                    "Доход в день",
                    format!("{:.2} млн", self.daily_income(i) / 1_000_000.),
                    None,
                ));
                rows.push(row(
                    "Казна",
                    format!("{:.2} млн", s.treasury / 1_000_000.),
                    None,
                ));
                rows.push(row(
                    "Ресурсы",
                    format!(
                        "{} / {} / {}",
                        s.resource_totals()[0],
                        s.resource_totals()[1],
                        s.resource_totals()[2]
                    ),
                    None,
                ));
                let names = [
                    "Завод",
                    "Агрокомплекс",
                    "Шахта",
                    "Электростанция",
                    "Инфраструктура",
                ];
                if self.player == Some(i) {
                    let costs = [15., 9., 12., 14., 18.];
                    for (kind, name) in names.iter().enumerate() {
                        let count = s.buildings[kind];
                        rows.push(row(
                            &format!("{name} · {count}/10"),
                            format!("Стоимость: {:.0} млн", costs[kind]),
                            Some(PanelAction::Build(kind)),
                        ));
                    }
                }
                for (index, placement) in self
                    .placements
                    .records()
                    .iter()
                    .enumerate()
                    .filter(|(_, r)| r.country == i)
                {
                    let city = self
                        .cities
                        .get(placement.city)
                        .map(city_label)
                        .unwrap_or("—");
                    let action = (self.player == Some(i)).then_some(PanelAction::Demolish(index));
                    rows.push(row(
                        names.get(placement.kind).copied().unwrap_or("Постройка"),
                        if action.is_some() {
                            format!("{city} · Снести")
                        } else {
                            city.into()
                        },
                        action,
                    ));
                }
            }
            2 => {
                for (j, p) in politics.parties.iter().enumerate() {
                    let mut r = row(
                        &p.name,
                        format!(
                            "{:.1}%{}",
                            p.support,
                            if p.id == politics.ruling_id {
                                format!(" · {}", locale::translate("Правящая", english()))
                            } else {
                                String::new()
                            }
                        ),
                        Some(PanelAction::Party(j)),
                    );
                    r.secondary = Some(match politics.party_leader(&self.countries[i].id, p.id) {
                        Some(leader) => format!(
                            "{} · {}: {}",
                            locale::translate(crate::profiles::IDEOLOGIES[p.id], english()),
                            locale::translate("Лидер", english()),
                            leader.name
                        ),
                        None => locale::translate(crate::profiles::IDEOLOGIES[p.id], english()),
                    });
                    r.height = 96;
                    r.bar = Some(PanelBar {
                        value: p.support,
                        color: party_color(p.id),
                        centered: false,
                    });
                    rows.push(r);
                }
                if let Some(p) = politics.parties.get(self.overview_party) {
                    if let Some(l) = politics.party_leader(&self.countries[i].id, p.id) {
                        let mut r = row(&l.name, l.role.into(), None);
                        r.portrait = l.portrait;
                        r.height = 88;
                        rows.push(r);
                    }
                }
                let people = crate::sorted_portraits::people(&self.countries[i].id);
                if !people.is_empty() {
                    rows.push(row(
                        "Персоналии страны",
                        "Из набора портретов страны".into(),
                        None,
                    ));
                    for &(name, portrait) in people.iter().take(10) {
                        let mut r = row(name, "Персона страны".into(), None);
                        r.portrait = Some(portrait);
                        r.height = 88;
                        rows.push(r);
                    }
                }
                if self.player == Some(i) {
                    for (name, action) in [
                        ("Кампания (100)", PanelAction::Boost),
                        ("Референдум (250)", PanelAction::Referendum),
                        ("Политическое действие (80)", PanelAction::Raid),
                    ] {
                        rows.push(row(name, String::new(), Some(action)));
                    }
                }
            }
            5 => {
                let economy_names = [
                    "Вольная экономика",
                    "Регулируемый рынок",
                    "Госкапитализм",
                    "Плановая экономика",
                    "Военная экономика",
                ];
                let manpower_names = [
                    "Только волонтёры",
                    "Ограниченный призыв",
                    "Всеобщий призыв",
                    "Продлённая служба",
                    "Тотальная мобилизация",
                ];
                let economy_descriptions = [
                    "Минимальное гос. вмешательство",
                    "Государство регулирует ключевые отрасли",
                    "Крупные предприятия в госсобственности",
                    "Государство планирует производство",
                    "Экономика переведена на военные рельсы",
                ];
                let manpower_descriptions = [
                    "Армия формируется исключительно добровольцами",
                    "Призыв части призывников на службу",
                    "Обязательная воинская повинность",
                    "Увеличенный срок службы",
                    "Мобилизация всех способных к службе",
                ];
                let economy_descriptions_en = [
                    "Minimal state intervention",
                    "Government regulates key industries",
                    "Major businesses in state ownership",
                    "Government plans production",
                    "Economy shifted to a war footing",
                ];
                let manpower_descriptions_en = [
                    "Army is composed entirely of volunteers",
                    "Part of eligible citizens are conscripted",
                    "Mandatory military service",
                    "Extended service terms",
                    "Mobilization of everyone fit to serve",
                ];
                rows.push(row("Экономические законы", String::new(), None));
                for (index, name) in economy_names.iter().enumerate() {
                    let tier = index as u8 + 1;
                    let current = s.economy_tier == tier;
                    let adjacent = !current && s.economy_tier.abs_diff(tier) == 1;
                    let cost = 150. * tier as f64;
                    let display_name = locale::translate(name, english());
                    let mut r = row(
                        &display_name,
                        if current {
                            format!(
                                "{} {tier} · {}",
                                locale::translate("Ступень", english()),
                                locale::translate("Активно", english())
                            )
                        } else if adjacent {
                            format!(
                                "{} {tier} · {} {:.0} {}{}",
                                locale::translate("Ступень", english()),
                                locale::translate("Принять", english()),
                                cost,
                                locale::translate("ПО", english()),
                                if s.points < cost {
                                    format!(
                                        " · {}",
                                        locale::translate("Не хватает очков", english())
                                    )
                                } else {
                                    String::new()
                                }
                            )
                        } else {
                            format!(
                                "{} {tier} · {}",
                                locale::translate("Ступень", english()),
                                locale::translate("Недоступно", english())
                            )
                        },
                        adjacent.then_some(PanelAction::Law(tier, false)),
                    );
                    r.secondary = Some(if english() {
                        economy_descriptions_en[index].into()
                    } else {
                        economy_descriptions[index].into()
                    });
                    let (effects, rates) = law_effect_lines(false, tier, english());
                    r.footnote = Some(effects);
                    r.footnote2 = (!rates.is_empty()).then_some(rates);
                    r.height = 124;
                    rows.push(r);
                }
                rows.push(row("Политика призыва", String::new(), None));
                for (index, name) in manpower_names.iter().enumerate() {
                    let tier = index as u8 + 1;
                    let current = s.manpower_tier == tier;
                    let adjacent = !current && s.manpower_tier.abs_diff(tier) == 1;
                    let cost = 150. * tier as f64;
                    let display_name = locale::translate(name, english());
                    let mut r = row(
                        &display_name,
                        if current {
                            format!(
                                "{} {tier} · {}",
                                locale::translate("Ступень", english()),
                                locale::translate("Активно", english())
                            )
                        } else if adjacent {
                            format!(
                                "{} {tier} · {} {:.0} {}{}",
                                locale::translate("Ступень", english()),
                                locale::translate("Принять", english()),
                                cost,
                                locale::translate("ПО", english()),
                                if s.points < cost {
                                    format!(
                                        " · {}",
                                        locale::translate("Не хватает очков", english())
                                    )
                                } else {
                                    String::new()
                                }
                            )
                        } else {
                            format!(
                                "{} {tier} · {}",
                                locale::translate("Ступень", english()),
                                locale::translate("Недоступно", english())
                            )
                        },
                        adjacent.then_some(PanelAction::Law(tier, true)),
                    );
                    r.secondary = Some(if english() {
                        manpower_descriptions_en[index].into()
                    } else {
                        manpower_descriptions[index].into()
                    });
                    let (effects, rates) = law_effect_lines(true, tier, english());
                    r.footnote = Some(effects);
                    r.footnote2 = (!rates.is_empty()).then_some(rates);
                    r.height = 124;
                    rows.push(r);
                }
            }
            _ => {
                if let Some(player) = self.player.filter(|&p| p != i) {
                    let a = &self.countries[player].id;
                    let b = &self.countries[i].id;
                    rows.push(row(
                        "Отношения",
                        format!("{:+.0}", self.diplomacy.relation(a, b)),
                        None,
                    ));
                    for (j, label) in [
                        "Улучшить отношения (15)",
                        "Ухудшить отношения (10)",
                        if self.diplomacy.has_trade(a, b) {
                            "Закрыть торговлю"
                        } else {
                            "Торговля (15)"
                        },
                        if self.diplomacy.has_sanctions(a, b) {
                            "Снять санкции"
                        } else {
                            "Санкции (15)"
                        },
                        if self.diplomacy.is_allied(a, b) {
                            "Расторгнуть союз"
                        } else {
                            "Союз (25)"
                        },
                        if self.diplomacy.has_conflict(a, b) {
                            "Заключить перемирие"
                        } else {
                            "Объявить войну"
                        },
                        "Предложить торговлю",
                        "Запросить снятие санкций",
                        "Передать участок",
                        "Запросить участок",
                        "Переговоры",
                    ]
                    .iter()
                    .enumerate()
                    {
                        rows.push(row(label, String::new(), Some(PanelAction::Diplomacy(j))));
                    }
                } else {
                    rows.push(row("Отношения", "Выберите иностранную страну".into(), None));
                }
            }
        }
        rows
    }
    fn panel_max_scroll(&self, rows: &[PanelRow]) -> i32 {
        let layout = self.panel_layout();
        (rows.iter().map(|r| r.height + 8).sum::<i32>() - (layout.bottom - 32 - layout.body)).max(0)
    }
    unsafe fn draw_overview(&mut self, dc: Hdc) {
        let Some(i) = self.selected else { return };
        let l = self.panel_layout();
        let gold = rgb(214, 181, 109);
        let fg = rgb(232, 234, 239);
        let muted = rgb(166, 171, 183);
        rounded(
            dc,
            Rect {
                left: l.left,
                top: l.top,
                right: l.right,
                bottom: l.bottom,
            },
            rgb(23, 25, 31),
        );
        self.flag(dc, i, l.left + 14, 54);
        text(dc, l.left + 60, 53, country_label(&self.countries[i]), gold);
        rounded(
            dc,
            Rect {
                left: l.right - 70,
                top: 49,
                right: l.right - 40,
                bottom: 78,
            },
            rgb(36, 39, 46),
        );
        text(
            dc,
            l.right - 63,
            51,
            if self.panel_expanded { "‹" } else { "›" },
            gold,
        );
        rounded(
            dc,
            Rect {
                left: l.right - 35,
                top: 49,
                right: l.right - 6,
                bottom: 78,
            },
            rgb(36, 39, 46),
        );
        text(dc, l.right - 29, 51, "×", muted);
        let tab_labels = self.panel_tabs(i);
        let tab_count = tab_labels.len() as i32;
        let tab_width = (l.right - l.left - 20 - 6 * (tab_count - 1)) / tab_count;
        for (j, label) in tab_labels.iter().enumerate() {
            let left = l.left + 10 + j as i32 * (tab_width + 6);
            rounded(
                dc,
                Rect {
                    left,
                    top: 94,
                    right: left + tab_width,
                    bottom: 130,
                },
                if j == self.overview_tab {
                    rgb(70, 60, 43)
                } else {
                    rgb(36, 39, 46)
                },
            );
            text(
                dc,
                left + 8,
                101,
                label,
                if j == self.overview_tab { gold } else { fg },
            );
        }
        let rows = self.panel_rows(i);
        self.panel_scroll = self.panel_scroll.clamp(0, self.panel_max_scroll(&rows));
        let saved = SaveDC(dc);
        IntersectClipRect(dc, l.left + 4, l.body, l.right, l.bottom - 32);
        let mut y = -self.panel_scroll;
        for r in rows {
            let rect = l.row(y, r.height);
            if rect.bottom > l.body && rect.top < l.bottom - 32 {
                rounded(
                    dc,
                    rect,
                    if r.action.is_some() {
                        rgb(43, 46, 55)
                    } else {
                        rgb(36, 39, 46)
                    },
                );
                let tx = if let Some(id) = r.portrait {
                    self.portrait(dc, Some(id), rect.left + 7, rect.top + 7, 48, 70);
                    rect.left + 63
                } else {
                    rect.left + 10
                };
                let saved_row = SaveDC(dc);
                IntersectClipRect(dc, tx, rect.top, rect.right - 5, rect.bottom);
                text(
                    dc,
                    tx,
                    rect.top + 8,
                    &r.title,
                    if r.action.is_some() { gold } else { fg },
                );
                text(dc, tx, rect.top + 32, &r.detail, muted);
                if let Some(secondary) = &r.secondary {
                    text(dc, tx, rect.top + 55, secondary, muted);
                }
                if let Some(footnote) = &r.footnote {
                    text(dc, tx, rect.top + 78, footnote, muted);
                }
                if let Some(footnote) = &r.footnote2 {
                    text(dc, tx, rect.top + 100, footnote, muted);
                }
                if let Some(bar) = r.bar {
                    let track = Rect {
                        left: tx,
                        top: rect.bottom - 12,
                        right: rect.right - 10,
                        bottom: rect.bottom - 6,
                    };
                    rounded(dc, track, rgb(26, 28, 34));
                    let width = track.right - track.left;
                    let clamped = bar.value.clamp(-100., 100.);
                    let fill = if bar.centered {
                        let center = track.left + width / 2;
                        let half = (width as f64 * clamped.abs() / 200.).round() as i32;
                        Rect {
                            left: if clamped < 0. { center - half } else { center },
                            top: track.top,
                            right: if clamped < 0. { center } else { center + half },
                            bottom: track.bottom,
                        }
                    } else {
                        Rect {
                            left: track.left,
                            top: track.top,
                            right: track.left
                                + (width as f64 * clamped.clamp(0., 100.) / 100.).round() as i32,
                            bottom: track.bottom,
                        }
                    };
                    if fill.right > fill.left {
                        rounded(dc, fill, bar.color);
                    }
                }
                RestoreDC(dc, saved_row);
            }
            y += r.height + 8;
        }
        RestoreDC(dc, saved);
        text(dc, l.left + 14, l.bottom - 27, &self.status, muted);
    }
    fn overview_click(&mut self, p: Pt) {
        let l = self.panel_layout();
        if !l.contains(p) {
            return;
        }
        if p.y < 84 && p.x >= l.right - 38 {
            self.show_overview = false;
            self.selected = None;
            self.invalidate_map();
            return;
        }
        if p.y < 84 && p.x >= l.right - 73 {
            self.panel_expanded = !self.panel_expanded;
            return;
        }
        if (94..130).contains(&p.y) {
            let Some(i) = self.selected else { return };
            let count = self.panel_tabs(i).len() as i32;
            let width = (l.right - l.left - 20 - 6 * (count - 1)) / count;
            let x = p.x - l.left - 10;
            if x < 0 {
                return;
            }
            let index = x / (width + 6);
            if index >= count || x % (width + 6) >= width {
                return;
            }
            self.overview_tab = index as usize;
            self.panel_scroll = 0;
            self.status.clear();
            return;
        }
        if p.y < l.body || p.y >= l.bottom - 32 {
            return;
        }
        let Some(i) = self.selected else { return };
        let rows = self.panel_rows(i);
        let mut y = -self.panel_scroll;
        let mut action = None;
        for row in rows {
            let r = l.row(y, row.height);
            if p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom {
                action = row.action;
                break;
            }
            y += row.height + 8;
        }
        let Some(action) = action else { return };
        match action {
            PanelAction::Play => {
                self.select_player(i);
                self.status.clear();
            }
            PanelAction::Party(j) => {
                self.overview_party = j;
            }
            PanelAction::Build(kind) if self.player == Some(i) => {
                self.pending_build = Some(kind);
                if self.target_scale < 16. {
                    self.target_scale = 16.;
                    self.clamp_target();
                }
                self.status = "Выберите город на карте".into();
            }
            PanelAction::Law(tier, manpower) if self.player == Some(i) => {
                let state = &mut self.states[i];
                let enacted = if manpower {
                    state.enact_manpower(tier)
                } else {
                    state.enact_economy(tier)
                };
                self.status = if enacted {
                    "Закон принят"
                } else {
                    "Недостаточно очков или переход недоступен"
                }
                .into();
            }
            PanelAction::Boost | PanelAction::Referendum | PanelAction::Raid
                if self.player == Some(i) =>
            {
                let s = &mut self.states[i];
                let ok = match action {
                    PanelAction::Boost => self.politics[i].boost(
                        self.overview_party,
                        &mut s.points,
                        &mut s.stability,
                        &mut s.support,
                    ),
                    PanelAction::Referendum => self.politics[i]
                        .referendum_with_manpower(
                            &mut s.points,
                            &mut s.stability,
                            &mut s.support,
                            &mut s.manpower,
                        )
                        .is_some(),
                    _ => self.politics[i].conduct_raids(
                        self.overview_party,
                        &mut s.points,
                        &mut s.stability,
                        &mut s.support,
                    ),
                };
                self.status = if ok {
                    "Действие выполнено"
                } else {
                    "Действие недоступно"
                }
                .into();
            }
            PanelAction::Demolish(index) if self.player == Some(i) => {
                self.status = if self.placements.demolish(index, i, &mut self.states[i]) {
                    "Постройка снесена"
                } else {
                    "Снос недоступен"
                }
                .into();
            }
            PanelAction::Diplomacy(j) => {
                let Some(player) = self.player.filter(|&p| p != i) else {
                    return;
                };
                if j == 6 {
                    self.open_crisis(i, Demand::TradeAgreement);
                    return;
                }
                if j == 7 {
                    self.open_crisis(i, Demand::LiftSanctions);
                    return;
                }
                if j == 8 {
                    self.show_overview = false;
                    self.start_transfer(player, i);
                    return;
                }
                if j == 9 {
                    self.show_overview = false;
                    self.start_transfer(i, player);
                    return;
                }
                if j == 10 {
                    self.toolbar_action(7);
                    return;
                }
                let a = &self.countries[player].id;
                let b = &self.countries[i].id;
                let points = &mut self.states[player].points;
                let ok = match j {
                    0 => self.diplomacy.improve(a, b, points).is_ok(),
                    1 => self.diplomacy.worsen(a, b, points).is_ok(),
                    2 => self.diplomacy.toggle_trade(a, b, points).is_ok(),
                    3 => self.diplomacy.toggle_sanctions(a, b, points).is_ok(),
                    4 => self.diplomacy.toggle_alliance(a, b, points).is_ok(),
                    5 => {
                        if self.diplomacy.has_conflict(a, b) {
                            self.diplomacy.ceasefire(a, b)
                        } else {
                            self.diplomacy
                                .declare_conflict(a, b, self.borders.adjacent(player, i))
                                .is_ok()
                        }
                    }
                    _ => false,
                };
                self.status = if ok {
                    "Действие выполнено"
                } else {
                    "Действие недоступно"
                }
                .into();
            }
            _ => (),
        }
        self.invalidate_map();
    }

    fn city_bonus(&self, country: usize) -> f64 {
        (self.city_populations[country] as f64 * 0.015).round()
    }
    fn refresh_city_populations(&mut self) {
        (self.city_owners, self.city_populations) = self
            .investment_sites
            .ownership_and_populations(&self.cities, &self.territory);
        self.invalidate_map();
    }
    fn screen(&self, p: MapPoint) -> Pt {
        Pt {
            x: ((p.x - self.center.x) * self.scale + self.width as f32 / 2.).round() as i32,
            y: ((p.y - self.center.y) * self.scale + self.height as f32 / 2.).round() as i32,
        }
    }
    fn world(&self, p: Pt) -> MapPoint {
        MapPoint {
            x: self.center.x + (p.x as f32 - self.width as f32 / 2.) / self.scale,
            y: self.center.y + (p.y as f32 - self.height as f32 / 2.) / self.scale,
        }
    }
    fn clamp_camera(center: &mut MapPoint, scale: f32, width: i32, height: i32) {
        let hw = width as f32 / scale / 2.;
        let hh = height as f32 / scale / 2.;
        center.x = if hw >= 180. {
            180.
        } else {
            center.x.clamp(hw, 360. - hw)
        };
        center.y = if hh >= 90. {
            90.
        } else {
            center.y.clamp(hh, 180. - hh)
        };
    }
    fn clamp(&mut self) {
        Self::clamp_camera(&mut self.center, self.scale, self.width, self.height);
        Self::clamp_camera(
            &mut self.target_center,
            self.target_scale,
            self.width,
            self.height,
        );
    }
    fn clamp_target(&mut self) {
        Self::clamp_camera(
            &mut self.target_center,
            self.target_scale,
            self.width,
            self.height,
        );
    }
    fn resize(&mut self, w: i32, h: i32) {
        self.width = w.max(1);
        self.height = h.max(1);
        let min = (self.width as f32 / 360.).min(self.height as f32 / 180.);
        self.scale = self.scale.max(min);
        self.target_scale = self.target_scale.max(min);
        self.clamp();
        self.invalidate_map();
    }
    unsafe fn release_backbuffer(&mut self) {
        if !self.backbuffer_dc.is_null() {
            if !self.backbuffer_old.is_null() {
                SelectObject(self.backbuffer_dc, self.backbuffer_old);
            }
            if !self.backbuffer_bitmap.is_null() {
                DeleteObject(self.backbuffer_bitmap);
            }
            DeleteDC(self.backbuffer_dc);
        }
        self.backbuffer_dc = null_mut();
        self.backbuffer_bitmap = null_mut();
        self.backbuffer_old = null_mut();
        self.backbuffer_width = 0;
        self.backbuffer_height = 0;
    }
    unsafe fn ensure_backbuffer(&mut self, target: Hdc) -> bool {
        if !self.backbuffer_dc.is_null()
            && self.backbuffer_width == self.width
            && self.backbuffer_height == self.height
        {
            return true;
        }
        self.release_backbuffer();
        let dc = CreateCompatibleDC(target);
        if dc.is_null() {
            return false;
        }
        let bitmap = CreateCompatibleBitmap(target, self.width, self.height);
        if bitmap.is_null() {
            DeleteDC(dc);
            return false;
        }
        let old = SelectObject(dc, bitmap);
        if old.is_null() {
            DeleteObject(bitmap);
            DeleteDC(dc);
            return false;
        }
        self.backbuffer_dc = dc;
        self.backbuffer_bitmap = bitmap;
        self.backbuffer_old = old;
        self.backbuffer_width = self.width;
        self.backbuffer_height = self.height;
        true
    }
    unsafe fn release_mapbuffer(&mut self) {
        if !self.map_dc.is_null() {
            if !self.map_old.is_null() {
                SelectObject(self.map_dc, self.map_old);
            }
            if !self.map_bitmap.is_null() {
                DeleteObject(self.map_bitmap);
            }
            DeleteDC(self.map_dc);
        }
        self.map_dc = null_mut();
        self.map_bitmap = null_mut();
        self.map_old = null_mut();
        self.map_width = 0;
        self.map_height = 0;
        self.invalidate_map();
    }
    unsafe fn ensure_mapbuffer(&mut self, target: Hdc) -> bool {
        let cache_width = self.width.saturating_mul(2).max(1);
        let cache_height = self.height.saturating_mul(2).max(1);
        if !self.map_dc.is_null()
            && self.map_width == cache_width
            && self.map_height == cache_height
        {
            return true;
        }
        self.release_mapbuffer();
        let dc = CreateCompatibleDC(target);
        if dc.is_null() {
            return false;
        }
        let bitmap = CreateCompatibleBitmap(target, cache_width, cache_height);
        if bitmap.is_null() {
            DeleteDC(dc);
            return false;
        }
        let old = SelectObject(dc, bitmap);
        if old.is_null() {
            DeleteObject(bitmap);
            DeleteDC(dc);
            return false;
        }
        self.map_dc = dc;
        self.map_bitmap = bitmap;
        self.map_old = old;
        self.map_width = cache_width;
        self.map_height = cache_height;
        self.invalidate_map();
        true
    }
    fn select_player(&mut self, i: usize) {
        if self
            .objectives
            .as_ref()
            .is_none_or(|o| o.country() != self.countries[i].id)
        {
            if let Some(old) = self.objectives.take() {
                self.archived_objectives.push(old);
            }
            self.objectives = Some(
                if let Some(j) = self
                    .archived_objectives
                    .iter()
                    .position(|o| o.country() == self.countries[i].id)
                {
                    self.archived_objectives.swap_remove(j)
                } else {
                    Objectives::new(&self.countries[i].id, &self.states[i])
                },
            );
        }
        self.player = Some(i);
        self.last_autosave = Instant::now();
        self.selected = Some(i);
        self.target_center = self.countries[i].label;
        self.target_scale = self
            .target_scale
            .max(self.width as f32 / 30.)
            .max(40.)
            .min(500.);
        self.clamp();
        self.invalidate_map();
    }
    fn trade_count(&self, i: usize) -> usize {
        self.diplomacy.trade_count(&self.countries[i].id)
    }
    fn update_objectives(&mut self) -> bool {
        let Some(i) = self.player else { return false };
        let count = self.trade_count(i);
        let finished = self
            .objectives
            .as_mut()
            .is_some_and(|o| !o.update(&mut self.states[i], count).is_empty());
        if finished {
            self.notify("Цель выполнена");
        }
        finished
    }
    fn tick(&mut self) -> bool {
        let now = Instant::now();
        let dt = now.duration_since(self.last).as_secs_f64().min(0.5);
        self.last = now;
        let previous_center = self.center;
        let previous_scale = self.scale;
        let camera_k = 1. - 0.88f32.powf((dt * 60.) as f32);
        self.center.x += (self.target_center.x - self.center.x) * camera_k;
        self.center.y += (self.target_center.y - self.center.y) * camera_k;
        self.scale += (self.target_scale - self.scale) * camera_k;
        Self::clamp_camera(&mut self.center, self.scale, self.width, self.height);
        let camera_settled = (self.target_center.x - self.center.x).abs() * self.scale < 0.05
            && (self.target_center.y - self.center.y).abs() * self.scale < 0.05
            && (self.target_scale - self.scale).abs() < 0.0005;
        if camera_settled {
            self.center = self.target_center;
            self.scale = self.target_scale;
        }
        let camera_changed = (self.center.x - previous_center.x).abs() > 0.00001
            || (self.center.y - previous_center.y).abs() > 0.00001
            || (self.scale - previous_scale).abs() > 0.00001;
        if camera_changed {
            self.map_dirty = true;
            if camera_settled {
                self.invalidate_map();
            }
        }
        let previous_feed_len = self.feed.len();
        let target_panel_width = if self.panel_expanded {
            490.0f32
        } else {
            340.0f32
        }
        .min(self.width as f32)
        .max(280.);
        let previous_panel_width = self.panel_width;
        self.panel_width +=
            (target_panel_width - self.panel_width) * (1. - (-dt as f32 * 12.).exp());
        if (target_panel_width - self.panel_width).abs() < 0.75 {
            self.panel_width = target_panel_width;
        }
        let panel_animated = (self.panel_width - previous_panel_width).abs() > 0.1;
        self.feed
            .retain(|(created, _)| now.duration_since(*created).as_secs() < 9);
        let feed_changed = previous_feed_len != self.feed.len();
        let finished = if now.duration_since(self.last_objective_update).as_millis() >= 100 {
            self.last_objective_update = now;
            self.update_objectives()
        } else {
            false
        };
        if self.player.is_some() && now.duration_since(self.last_autosave).as_secs() >= 10 {
            self.autosave();
        }
        if self.paused || self.player.is_none() {
            return camera_changed || finished || feed_changed || panel_animated;
        }
        self.fraction += dt * [1., 2., 3., 10., 20.][self.speed];
        let n = self.fraction.floor() as u64;
        self.fraction -= n as f64;
        for _ in 0..n {
            self.hours += 1;
            for (i, s) in self.states.iter_mut().enumerate() {
                s.hour();
                s.points = (s.points + self.politics[i].point_modifier()).max(0.);
                if self.hours % 24 == 0 {
                    let modifier = self.diplomacy.income_modifier(&self.countries[i].id) as f64
                        + self.politics[i].income_modifier();
                    s.treasury += s.income_with_city_bonus(
                        modifier,
                        (self.city_populations[i] as f64 * 0.015).round(),
                    );
                    self.politics[i].day();
                }
            }
            if self.hours % 24 == 0 {
                self.diplomacy.day();
                if matches!(self.map_mode, 1 | 4) {
                    self.invalidate_map();
                }
            }
            self.process_crises();
        }
        camera_changed || n > 0 || finished || feed_changed || panel_animated
    }
    fn open_crisis(&mut self, target: usize, demand: Demand) {
        let Some(player) = self.player else { return };
        if self.states[player].points < 15. {
            self.status = "Недостаточно очков".into();
            return;
        }
        let a = &self.countries[player].id;
        let b = &self.countries[target].id;
        match self.crises.open(a, b, demand, self.hours, 72) {
            Ok(id) => {
                self.states[player].points -= 15.;
                self.toolbar_action(7);
                self.active_crisis = Some(id);
                self.status = "Предложение отправлено".into();
            }
            Err(_) => self.status = "Переговоры уже идут или недоступны".into(),
        }
    }
    fn process_crises(&mut self) {
        let Some(player) = self.player else { return };
        let player_id = &self.countries[player].id;
        let replies: Vec<_> = self
            .crises
            .iter()
            .filter(|c| {
                c.resolution.is_none()
                    && c.recipient != *player_id
                    && self.hours >= c.created.saturating_add(24)
            })
            .map(|c| (c.id, c.proposer.clone(), c.recipient.clone(), c.demand))
            .collect();
        for (id, a, b, demand) in replies {
            let accept = match demand {
                Demand::TradeAgreement => {
                    self.diplomacy.relation(&a, &b) >= 0.
                        && !self.diplomacy.has_sanctions(&a, &b)
                        && !self.diplomacy.has_sanctions(&b, &a)
                }
                Demand::LiftSanctions => {
                    self.diplomacy.relation(&a, &b) >= 25. && self.diplomacy.has_sanctions(&b, &a)
                }
                Demand::Territory { .. } => false,
            };
            let _ = self.crises.respond(
                id,
                &b,
                if accept {
                    Decision::Accept
                } else {
                    Decision::Reject
                },
                self.hours,
            );
        }
        self.crises.tick(self.hours);
        for outcome in self.crises.take_outcomes() {
            if outcome.resolution == Resolution::Accepted {
                let mut free = 1_000_000.;
                let applied = match outcome.demand {
                    Demand::TradeAgreement => {
                        self.diplomacy
                            .has_trade(&outcome.proposer, &outcome.recipient)
                            || self.diplomacy.toggle_trade(
                                &outcome.proposer,
                                &outcome.recipient,
                                &mut free,
                            ) == Ok(true)
                    }
                    Demand::LiftSanctions => {
                        !self
                            .diplomacy
                            .has_sanctions(&outcome.recipient, &outcome.proposer)
                            || self.diplomacy.toggle_sanctions(
                                &outcome.recipient,
                                &outcome.proposer,
                                &mut free,
                            ) == Ok(false)
                    }
                    Demand::Territory { .. } => false,
                };
                if applied {
                    self.invalidate_map();
                }
                self.notify(if applied {
                    "Соглашение принято"
                } else {
                    "Условия соглашения недоступны"
                });
            } else {
                self.notify("Переговоры завершены без соглашения");
            }
        }
        self.crises.prune_delivered();
    }
    fn new_game(&mut self) {
        self.feed.clear();
        let seed = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .subsec_nanos();
        self.states = self
            .countries
            .iter()
            .map(|c| State::with_seed(&c.id, seed))
            .collect();
        self.politics = self
            .countries
            .iter()
            .map(|c| Politics::new(&c.id, seed))
            .collect();
        self.diplomacy = Diplomacy::default();
        self.placements = Placements::default();
        self.territory = Territory::default();
        self.refresh_city_populations();
        self.transfer = None;
        self.crises = CrisisManager::default();
        self.objectives = None;
        self.archived_objectives.clear();
        self.civic = self.civic_defaults.clone();
        self.show_overview = false;
        self.show_objectives = false;
        self.show_crises = false;
        self.active_crisis = None;
        self.hours = 0;
        self.fraction = 0.;
        self.speed = 0;
        self.paused = false;
        self.player = None;
        self.selected = None;
        self.pending_build = None;
        self.inspect_city = None;
        self.city_build_mode = true;
        self.show_politics = false;
        self.show_economy = false;
        self.show_manpower = false;
        self.status.clear();
        self.menu = false;
    }
    fn menu_action(&mut self, action: usize) {
        match action {
            0 => self.new_game(),
            3 => toggle_language(),
            2 => {
                self.load_from(self.autosave_path());
                if self.player.is_some() {
                    self.menu = false;
                }
            }
            1 => {
                self.load();
                if self.player.is_some() {
                    self.menu = false;
                }
            }
            4 => {
                if let Some(path) = choose_web_save() {
                    self.import_web_save(&path);
                }
            }
            _ => (),
        }
    }
    fn menu_button(&self, p: Pt) -> Option<usize> {
        let x = self.width / 2;
        let y = self.height / 2;
        if p.x < x - 160 || p.x > x + 160 {
            return None;
        }
        if (y - 35..y + 5).contains(&p.y) {
            Some(0)
        } else if (y + 10..y + 50).contains(&p.y) {
            Some(1)
        } else if (y + 55..y + 95).contains(&p.y) {
            Some(2)
        } else if (y + 100..y + 140).contains(&p.y) {
            Some(3)
        } else if (y + 145..y + 185).contains(&p.y) {
            Some(4)
        } else {
            None
        }
    }
    fn start_transfer(&mut self, from: usize, to: usize) {
        self.transfer = Some(TransferDraft {
            from,
            to,
            base: None,
            points: Vec::new(),
        });
        self.status.clear();
    }
    fn finish_transfer(&mut self) {
        let Some(d) = self.transfer.as_ref() else {
            return;
        };
        let Some(base) = d.base else {
            self.status = "Добавьте точки контура".into();
            return;
        };
        let mut candidate = self.territory.clone();
        if candidate
            .transfer(&self.countries, base, d.from, d.to, d.points.clone())
            .is_err()
        {
            self.status = "Контур пересекает границу или недоступен".into();
            return;
        }
        if !self
            .placements
            .reconcile(&self.countries, &self.cities, &candidate, &mut self.states)
        {
            self.status = "Превышен лимит построек".into();
            return;
        }
        let moved = self
            .cities
            .iter()
            .enumerate()
            .filter(|(index, city)| {
                self.city_owners.get(*index).copied().flatten() == Some(d.from)
                    && self
                        .base_at(city.point)
                        .and_then(|base| candidate.owner_in_known_base(base, city.point))
                        == Some(d.to)
            })
            .map(|(_, city)| city.population as f64)
            .sum::<f64>();
        let (from, to) = if d.from < d.to {
            let (a, b) = self.civic.split_at_mut(d.to);
            (&mut a[d.from], &mut b[0])
        } else {
            let (a, b) = self.civic.split_at_mut(d.from);
            (&mut b[0], &mut a[d.to])
        };
        from.transfer_to(to, moved);
        self.territory = candidate;
        self.refresh_city_populations();
        self.transfer = None;
        self.status = "Территория передана".into();
    }
    fn transfer_click(&mut self, p: Pt) {
        if p.x >= self.width - 278 {
            if (270..305).contains(&p.y) {
                self.finish_transfer();
            } else if (315..350).contains(&p.y) {
                self.transfer = None;
                self.status.clear();
            }
            return;
        }
        if p.y < 40 || p.y >= self.height - 29 {
            return;
        }
        let w = self.world(p);
        let Some(d) = self.transfer.as_mut() else {
            return;
        };
        let base = d
            .base
            .or_else(|| self.countries.iter().position(|c| c.contains(w)));
        if let Some(base) = base {
            if self.territory.owner_in(&self.countries, base, w) == Some(d.from)
                && d.points.len() < 2048
            {
                d.base = Some(base);
                d.points.push(w);
                self.status.clear();
            } else {
                self.status = "Точка вне выбранной территории".into();
            }
        } else {
            self.status = "Точка вне выбранной территории".into();
        }
    }
    fn toolbar_action(&mut self, action: usize) {
        if action == 8 {
            self.open_overview();
            return;
        }
        if action == 3 {
            self.save();
            return;
        }
        self.show_overview = false;
        if action != 7 {
            self.show_crises = false;
        }
        if action != 5 {
            self.show_objectives = false;
        }
        match action {
            0 => self.map_mode = (self.map_mode + 1) % 5,
            1 | 6 => self.open_player_tab(3),
            2 => self.open_player_tab(1),
            4 => self.load(),
            5 => {
                if let Some(player) = self.player {
                    self.selected = Some(player);
                    self.show_objectives = true;
                    self.show_economy = false;
                    self.show_politics = false;
                    self.inspect_city = None;
                    self.pending_build = None;
                }
            }
            7 => {
                if let Some(player) = self.player {
                    self.selected = Some(player);
                    self.show_crises = true;
                    self.show_economy = false;
                    self.show_politics = false;
                    self.inspect_city = None;
                    self.pending_build = None;
                    let id = &self.countries[player].id;
                    self.active_crisis = self
                        .crises
                        .iter()
                        .find(|c| {
                            c.resolution.is_none() && (c.proposer == *id || c.recipient == *id)
                        })
                        .map(|c| c.id);
                }
            }
            _ => (),
        }
    }
    fn toolbar_layout(&self) -> &'static [(usize, &'static str, i32)] {
        const FULL: &[(usize, &str, i32)] = &[
            (3, "Сохранить", 90),
            (4, "Загрузить", 90),
            (5, "Задачи", 80),
            (7, "Переговоры", 110),
        ];
        const COMPACT: &[(usize, &str, i32)] = &[
            (3, "Сохранить", 90),
            (4, "Загрузить", 90),
            (5, "Задачи", 80),
            (7, "Переговоры", 105),
        ];
        if self.width >= 1100 {
            FULL
        } else {
            COMPACT
        }
    }
    fn footer_controls(&self) -> (i32, i32, i32, i32, i32) {
        let wide = self.width >= 1100;
        let mode_width = if wide { 62 } else { 42 };
        let date_left = 6 + 5 * (mode_width + 3) + 12;
        let date_width = if wide { 150 } else { 100 };
        let pause_left = date_left + date_width + 8;
        let pause_width = if wide { 60 } else { 45 };
        let speed_left = pause_left + pause_width + 8;
        let speed_width = if wide { 27 } else { 19 };
        (date_left, pause_left, pause_width, speed_left, speed_width)
    }
    fn toolbar_hit(&self, p: Pt) -> Option<usize> {
        if self.width < 900 || p.y < self.height - 29 {
            return None;
        }
        let layout = self.toolbar_layout();
        let mut x = self.width - layout.iter().map(|v| v.2).sum::<i32>();
        for &(action, _, width) in layout {
            if (x..x + width).contains(&p.x) {
                return Some(action);
            }
            x += width;
        }
        None
    }
    fn place_pending_build(&mut self, p: Pt) {
        let Some(kind) = self.pending_build else {
            return;
        };
        let nearest = self
            .cities
            .iter()
            .enumerate()
            .filter_map(|(i, c)| {
                let q = self.screen(c.point);
                let d = (q.x - p.x) as f64 * (q.x - p.x) as f64
                    + (q.y - p.y) as f64 * (q.y - p.y) as f64;
                (d <= 16. * 16.).then_some((i, d))
            })
            .min_by(|a, b| a.1.total_cmp(&b.1))
            .map(|x| x.0);
        if let (Some(player), Some(city)) = (self.player, nearest) {
            let ok = self.placements.build(
                player,
                city,
                kind,
                &self.countries,
                &self.cities,
                &self.territory,
                &mut self.states[player],
            );
            self.status = if ok {
                "Постройка завершена".into()
            } else {
                "Город вне страны или недостаточно средств".into()
            };
            if ok {
                self.pending_build = None;
            }
        } else {
            self.status = "Выберите город на карте".into();
        }
    }
    fn click(&mut self, p: Pt) {
        if self.menu {
            if let Some(action) = self.menu_button(p) {
                self.menu_action(action);
            }
            return;
        }
        let mode_width = if self.width >= 1100 { 62 } else { 42 };
        let mode_step = mode_width + 3;
        if p.y >= self.height - 29 && (6..6 + mode_step * 5).contains(&p.x) {
            let offset = p.x - 6;
            let index = offset / mode_step;
            if index < 5 && offset % mode_step < mode_width {
                self.map_mode = [0, 2, 4, 1, 3][index as usize];
            }
            return;
        }
        if p.y >= self.height - 29 {
            let (_, pause_left, pause_width, speed_left, speed_width) = self.footer_controls();
            if (pause_left..pause_left + pause_width).contains(&p.x) {
                self.paused = !self.paused;
                return;
            }
            let step = speed_width + 3;
            if (speed_left..speed_left + step * 5).contains(&p.x) {
                let x = p.x - speed_left;
                if x % step < speed_width {
                    self.speed = (x / step) as usize;
                    self.fraction = 0.;
                }
                return;
            }
        }
        if let Some(action) = self.toolbar_hit(p) {
            self.toolbar_action(action);
            return;
        }
        if let Some(player) = self.player {
            let panel_contains = self.show_overview && self.panel_layout().contains(p);
            if !panel_contains && (49..181).contains(&p.y) && (10..286).contains(&p.x) {
                self.selected = Some(player);
                self.show_overview = true;
                self.overview_tab = 0;
                self.panel_scroll = 0;
                self.status.clear();
                return;
            }
            if !panel_contains
                && (49..181).contains(&p.y)
                && (296..548).contains(&p.x)
                && 548 < self.width - self.panel_width.round() as i32
            {
                self.selected = Some(player);
                self.show_overview = true;
                self.overview_tab = 3;
                self.panel_scroll = 0;
                self.status.clear();
                return;
            }
        }
        if self.show_overview {
            if !self.panel_layout().contains(p) && p.y >= 40 && p.y < self.height - 29 {
                if self.pending_build.is_some() {
                    self.place_pending_build(p);
                    return;
                }
                if let Some(owner) = self.owner_at(&self.territory, self.world(p)) {
                    if self.selected != Some(owner) {
                        self.overview_tab = 0;
                    }
                    self.selected = Some(owner);
                    self.panel_scroll = 0;
                    self.status.clear();
                }
                return;
            }
            self.overview_click(p);
            return;
        }
        if self.transfer.is_some() {
            self.transfer_click(p);
            return;
        }
        if self.show_objectives && p.x >= self.width - 278 && p.y >= 40 && p.y < self.height - 29 {
            if (430..465).contains(&p.y) {
                self.show_objectives = false;
            }
            return;
        }
        if self.show_crises && p.x >= self.width - 278 && p.y >= 40 && p.y < self.height - 29 {
            let ids: Vec<_> = self
                .crises
                .iter()
                .filter(|c| {
                    c.resolution.is_none()
                        && self.player.is_some_and(|i| {
                            c.proposer == self.countries[i].id
                                || c.recipient == self.countries[i].id
                        })
                })
                .take(5)
                .map(|c| c.id)
                .collect();
            if (110..260).contains(&p.y) {
                self.active_crisis = ids.get(((p.y - 110) / 30) as usize).copied();
            } else if (310..410).contains(&p.y) {
                if let (Some(id), Some(player)) = (self.active_crisis, self.player) {
                    let actor = &self.countries[player].id;
                    let decision = match (p.y - 310) / 35 {
                        0 => Decision::Accept,
                        1 => Decision::Reject,
                        _ => Decision::Counter(
                            if self
                                .crises
                                .get(id)
                                .is_some_and(|c| c.demand == Demand::TradeAgreement)
                            {
                                Demand::LiftSanctions
                            } else {
                                Demand::TradeAgreement
                            },
                        ),
                    };
                    if self.crises.respond(id, actor, decision, self.hours).is_ok() {
                        self.process_crises();
                        self.active_crisis = None;
                    } else {
                        self.status = "Ответ недоступен".into();
                    }
                }
            } else if (420..455).contains(&p.y) {
                self.show_crises = false;
            }
            return;
        }
        if p.y < 40 || p.y > self.height - 29 {
            return;
        }
        if self.player.is_none() {
            if let Some(i) = self.selected {
                if p.x >= self.width - 278 {
                    if (195..240).contains(&p.y) {
                        self.select_player(i);
                        self.status.clear();
                    }
                    return;
                }
            }
            let w = self.world(p);
            self.selected = self.owner_at(&self.territory, w);
            self.status.clear();
            return;
        }
        if let (Some(city), Some(player)) = (self.inspect_city, self.player) {
            if p.x >= self.width - 278 {
                if (112..145).contains(&p.y) {
                    self.city_build_mode = !self.city_build_mode;
                    return;
                }
                if (150..300).contains(&p.y) {
                    let kind = ((p.y - 150) / 30) as usize;
                    if self.city_build_mode {
                        let ok = self.placements.build(
                            player,
                            city,
                            kind,
                            &self.countries,
                            &self.cities,
                            &self.territory,
                            &mut self.states[player],
                        );
                        self.status = if ok {
                            "Постройка завершена".into()
                        } else {
                            "Недостаточно средств или достигнут лимит".into()
                        };
                    } else if let Some(index) = self
                        .placements
                        .records()
                        .iter()
                        .position(|r| r.city == city && r.country == player && r.kind == kind)
                    {
                        self.status =
                            if self
                                .placements
                                .demolish(index, player, &mut self.states[player])
                            {
                                "Постройка снесена".into()
                            } else {
                                "Снос недоступен".into()
                            };
                    }
                }
                return;
            }
            self.inspect_city = None;
        }
        if self.pending_build.is_some() {
            if p.x >= self.width - 278 {
                return;
            }
            self.place_pending_build(p);
            return;
        }
        if self.show_economy && self.selected == self.player && p.x >= self.width - 278 {
            if (420..465).contains(&p.y) {
                self.show_economy = false;
            } else if (475..510).contains(&p.y) {
                self.toolbar_action(6);
            }
            return;
        }
        if self.show_politics && self.selected == self.player && p.x >= self.width - 278 {
            if let Some(i) = self.player {
                if (350..380).contains(&p.y) {
                    let s = &mut self.states[i];
                    self.status = if self.politics[i]
                        .referendum(&mut s.points, &mut s.stability, &mut s.support)
                        .is_some()
                    {
                        "Референдум завершён".into()
                    } else {
                        "Референдум недоступен".into()
                    };
                }
                if (208..328).contains(&p.y) {
                    let index = ((p.y - 208) / 30) as usize;
                    let state = &mut self.states[i];
                    self.status = if self.politics[i].boost(
                        index,
                        &mut state.points,
                        &mut state.stability,
                        &mut state.support,
                    ) {
                        "Кампания начата".into()
                    } else {
                        "Недостаточно очков".into()
                    };
                }
            }
            return;
        }
        if let (Some(player), Some(target)) = (self.player, self.selected) {
            if p.x >= self.width - 278 && player != target {
                if (365..395).contains(&p.y) {
                    let a = &self.countries[player].id;
                    let b = &self.countries[target].id;
                    self.status = if self.diplomacy.ceasefire(a, b) {
                        "Перемирие заключено".into()
                    } else {
                        match self.diplomacy.declare_conflict(
                            a,
                            b,
                            self.borders.adjacent(player, target),
                        ) {
                            Ok(()) => "Война объявлена".into(),
                            Err(_) => "Нет общей границы".into(),
                        }
                    };
                    return;
                }
                if (600..635).contains(&p.y) {
                    self.toolbar_action(7);
                    return;
                }
                if (400..435).contains(&p.y) {
                    self.start_transfer(player, target);
                    return;
                }
                if (490..525).contains(&p.y) {
                    self.open_crisis(target, Demand::TradeAgreement);
                    return;
                }
                if (530..565).contains(&p.y) {
                    self.open_crisis(target, Demand::LiftSanctions);
                    return;
                }
                if (440..475).contains(&p.y) {
                    self.start_transfer(target, player);
                    return;
                }
                if (208..358).contains(&p.y) {
                    let a = &self.countries[player].id;
                    let b = &self.countries[target].id;
                    let points = &mut self.states[player].points;
                    let result = match (p.y - 208) / 30 {
                        0 => self.diplomacy.improve(a, b, points).map(|_| ()),
                        1 => self.diplomacy.worsen(a, b, points).map(|_| ()),
                        2 => self.diplomacy.toggle_trade(a, b, points).map(|_| ()),
                        3 => self.diplomacy.toggle_sanctions(a, b, points).map(|_| ()),
                        _ => self.diplomacy.toggle_alliance(a, b, points).map(|_| ()),
                    };
                    self.status = if result.is_ok() {
                        "Действие выполнено".into()
                    } else {
                        "Действие недоступно".into()
                    };
                }
                return;
            }
        }
        if self.selected.is_some() && self.selected == self.player && p.x >= self.width - 278 {
            if p.y >= 208 && p.y < 358 {
                let kind = ((p.y - 208) / 30) as usize;
                self.pending_build = Some(kind);
                if self.target_scale < 16. {
                    self.target_scale = 16.;
                    self.clamp_target();
                }
                self.status = "Выберите город на карте".into();
            } else if (365..400).contains(&p.y) {
                self.show_manpower = !self.show_manpower;
            } else if p.y >= 410 && p.y < 560 {
                let tier = ((p.y - 410) / 30 + 1) as u8;
                let s = &mut self.states[self.selected.unwrap()];
                let enacted = if self.show_manpower {
                    s.enact_manpower(tier)
                } else {
                    s.enact_economy(tier)
                };
                self.status = if enacted {
                    "Закон принят".into()
                } else {
                    "Недостаточно очков или переход недоступен".into()
                };
            }
            return;
        }
        let w = self.world(p);
        self.selected = self.owner_at(&self.territory, w);
        self.show_politics = false;
        self.show_economy = false;
        self.show_crises = false;
        self.show_objectives = false;
        self.status.clear();
    }
    fn zoom(&mut self, p: Pt, delta: i16) {
        let min = (self.width as f32 / 360.).min(self.height as f32 / 180.);
        let before = self.target_scale;
        let after = (before * 1.1f32.powf(delta as f32 / 120.)).clamp(min, 500.);
        let world = MapPoint {
            x: self.target_center.x + (p.x as f32 - self.width as f32 / 2.) / before,
            y: self.target_center.y + (p.y as f32 - self.height as f32 / 2.) / before,
        };
        self.target_scale = after;
        self.target_center = MapPoint {
            x: world.x - (p.x as f32 - self.width as f32 / 2.) / after,
            y: world.y - (p.y as f32 - self.height as f32 / 2.) / after,
        };
        self.clamp_target();
    }
    unsafe fn blit_region(&self, g: Handle, img: Handle, bounds: [f32; 4], iw: f32, ih: f32) {
        if img.is_null() {
            return;
        }
        let a = self.world(Pt { x: 0, y: 0 });
        let b = self.world(Pt {
            x: self.width,
            y: self.height,
        });
        let l = bounds[0].max(a.x);
        let t = bounds[1].max(a.y);
        let r = bounds[2].min(b.x);
        let bot = bounds[3].min(b.y);
        if r <= l || bot <= t {
            return;
        }
        let (x, y) = ((l - a.x) * self.scale, (t - a.y) * self.scale);
        let sx = (l - bounds[0]) / (bounds[2] - bounds[0]) * iw;
        let sy = (t - bounds[1]) / (bounds[3] - bounds[1]) * ih;
        let sw = (r - l) / (bounds[2] - bounds[0]) * iw;
        let sh = (bot - t) / (bounds[3] - bounds[1]) * ih;
        GdipDrawImageRectRect(
            g,
            img,
            x,
            y,
            (r - l) * self.scale,
            (bot - t) * self.scale,
            sx,
            sy,
            sw,
            sh,
            2,
            null_mut(),
            null_mut(),
            null_mut(),
        );
    }
    unsafe fn map(&mut self, dc: Hdc) {
        let mut g = null_mut();
        if GdipCreateFromHDC(dc, &mut g) != 0 {
            return;
        }
        GdipSetInterpolationMode(g, 5);
        self.blit_region(g, self.base, [0., 0., 360., 180.], 1350., 675.);
        let level = ((240. / self.scale).log2().ceil() as i32).clamp(0, 6);
        if level < 6 {
            let iw = 86400i32 >> level;
            let ih = 43200i32 >> level;
            let a = self.world(Pt { x: 0, y: 0 });
            let b = self.world(Pt {
                x: self.width,
                y: self.height,
            });
            let x0 = ((a.x / 360. * iw as f32 / 2160.).floor() as i32).max(0);
            let y0 = ((a.y / 180. * ih as f32 / 2160.).floor() as i32).max(0);
            let x1 = ((b.x / 360. * iw as f32 / 2160.).floor() as i32).min((iw - 1) / 2160);
            let y1 = ((b.y / 180. * ih as f32 / 2160.).floor() as i32).min((ih - 1) / 2160);
            for y in y0..=y1 {
                for x in x0..=x1 {
                    let key = (level, x, y);
                    if !self.tiles.contains_key(&key) {
                        if self.tiles.len() >= 24 {
                            if let Some(k) = self
                                .tile_usage
                                .iter()
                                .min_by_key(|(_, used)| *used)
                                .map(|(key, _)| *key)
                            {
                                if let Some(old) = self.tiles.remove(&k) {
                                    if !old.is_null() {
                                        GdipDisposeImage(old);
                                    }
                                }
                                self.tile_usage.remove(&k);
                            }
                        }
                        let p = self
                            .tile_root
                            .join(level.to_string())
                            .join(format!("{x}_{y}.jpg"));
                        self.tiles.insert(key, image(&p));
                    }
                    self.tile_clock = self.tile_clock.wrapping_add(1);
                    self.tile_usage.insert(key, self.tile_clock);
                    let tw = 2160.min(iw - x * 2160) as f32;
                    let th = 2160.min(ih - y * 2160) as f32;
                    let bounds = [
                        x as f32 * 2160. / iw as f32 * 360.,
                        y as f32 * 2160. / ih as f32 * 180.,
                        (x as f32 * 2160. + tw) / iw as f32 * 360.,
                        (y as f32 * 2160. + th) / ih as f32 * 180.,
                    ];
                    self.blit_region(g, self.tiles[&key], bounds, tw, th);
                }
            }
        }
        GdipDeleteGraphics(g);
    }
    unsafe fn draw_terrain(&self, dc: Hdc) {
        let target = dc;
        let layer = CreateCompatibleDC(target);
        let bitmap = CreateCompatibleBitmap(target, self.width, self.height);
        if layer.is_null() || bitmap.is_null() {
            if !layer.is_null() {
                DeleteDC(layer);
            }
            if !bitmap.is_null() {
                DeleteObject(bitmap);
            }
            return;
        }
        let previous = SelectObject(layer, bitmap);
        BitBlt(
            layer,
            0,
            0,
            self.width,
            self.height,
            target,
            0,
            0,
            0x00CC0020,
        );
        let dc = layer;
        let saved = SaveDC(dc);
        SetPolyFillMode(dc, 1);
        BeginPath(dc);
        let a = self.world(Pt { x: 0, y: 0 });
        let b = self.world(Pt {
            x: self.width,
            y: self.height,
        });
        for c in &self.countries {
            if c.bounds[2] < a.x || c.bounds[3] < a.y || c.bounds[0] > b.x || c.bounds[1] > b.y {
                continue;
            }
            for poly in &c.polygons {
                for ring in poly {
                    if ring.len() < 3 {
                        continue;
                    }
                    let first = self.screen(ring[0]);
                    MoveToEx(dc, first.x, first.y, null_mut());
                    for &p in &ring[1..] {
                        let p = self.screen(p);
                        LineTo(dc, p.x, p.y);
                    }
                    CloseFigure(dc);
                }
            }
        }
        EndPath(dc);
        if SelectClipPath(dc, 1) == 0 {
            RestoreDC(dc, saved);
            SelectObject(layer, previous);
            DeleteObject(bitmap);
            DeleteDC(layer);
            return;
        }
        for belt in terrain::BELTS {
            for &(kind, width, _) in terrain::strokes(belt.kind) {
                let color = if kind == terrain::Terrain::Mountains {
                    rgb(157, 91, 61)
                } else {
                    rgb(168, 140, 70)
                };
                let pen = CreatePen(0, (width * self.scale).round().max(1.) as i32, color);
                let old = SelectObject(dc, pen);
                for (j, &p) in belt.points.iter().enumerate() {
                    let (x, y) = terrain::project(p);
                    let p = self.screen(MapPoint { x, y });
                    if j == 0 {
                        MoveToEx(dc, p.x, p.y, null_mut());
                    } else {
                        LineTo(dc, p.x, p.y);
                    }
                }
                SelectObject(dc, old);
                DeleteObject(pen);
            }
        }
        RestoreDC(dc, saved);
        AlphaBlend(
            target,
            0,
            0,
            self.width,
            self.height,
            layer,
            0,
            0,
            self.width,
            self.height,
            Blend {
                op: 0,
                flags: 0,
                alpha: 135,
                format: 0,
            },
        );
        SelectObject(layer, previous);
        DeleteObject(bitmap);
        DeleteDC(layer);
        let dc = target;
        if self.scale > 40. {
            for belt in terrain::BELTS {
                let (lon, lat) = belt.points[belt.points.len() / 2];
                let p = self.screen(MapPoint {
                    x: lon + 180.,
                    y: 90. - lat,
                });
                if p.x > 0 && p.x < self.width - 100 && p.y > 45 && p.y < self.height - 30 {
                    text(dc, p.x, p.y, belt.name, rgb(245, 221, 158));
                }
            }
        }
    }
    fn diplomatic_color(&self, i: usize) -> u32 {
        let Some(player) = self.player else {
            return rgb(73, 86, 91);
        };
        if player == i {
            return rgb(160, 115, 48);
        }
        let a = &self.countries[player].id;
        let b = &self.countries[i].id;
        if self.diplomacy.has_conflict(a, b) {
            return rgb(176, 62, 54);
        }
        if self.diplomacy.is_allied(a, b) {
            return rgb(53, 148, 88);
        }
        if self.diplomacy.has_sanctions(a, b) || self.diplomacy.has_sanctions(b, a) {
            return rgb(171, 89, 46);
        }
        if self.diplomacy.has_trade(a, b) {
            return rgb(43, 126, 117);
        }
        let relation = self.diplomacy.relation(a, b).clamp(-100., 100.);
        if relation >= 0. {
            rgb(
                (72. - relation * 0.25) as u32,
                (85. + relation * 0.55) as u32,
                (91. + relation * 0.1) as u32,
            )
        } else {
            rgb(
                (72. - relation * 0.8) as u32,
                (85. + relation * 0.25) as u32,
                (91. + relation * 0.3) as u32,
            )
        }
    }
    unsafe fn draw_map_legend(&self, dc: Hdc) {
        let legend: Vec<(&str, u32)> = match self.map_mode {
            1 => vec![
                (
                    if english() { "Low" } else { "Низк." },
                    hsl_rgb(18., 0.68, 0.34),
                ),
                (
                    if english() { "Mid" } else { "Сред." },
                    hsl_rgb(75., 0.73, 0.41),
                ),
                (
                    if english() { "High" } else { "Высок." },
                    hsl_rgb(136., 0.78, 0.48),
                ),
            ],
            3 => vec![
                (
                    if english() {
                        "Plains"
                    } else {
                        "Равнины"
                    },
                    hsl_rgb(150., 0.20, 0.32),
                ),
                (if english() { "Hills" } else { "Холмы" }, rgb(168, 140, 70)),
                (
                    if english() { "Mountains" } else { "Горы" },
                    rgb(157, 91, 61),
                ),
            ],
            4 => vec![
                (if english() { "You" } else { "Вы" }, rgb(160, 115, 48)),
                (
                    if english() { "Alliance" } else { "Союз" },
                    rgb(53, 148, 88),
                ),
                (if english() { "Trade" } else { "Торг." }, rgb(43, 126, 117)),
                (
                    if english() {
                        "Sanctions"
                    } else {
                        "Санкц."
                    },
                    rgb(171, 89, 46),
                ),
                (if english() { "War" } else { "Война" }, rgb(176, 62, 54)),
            ],
            _ => return,
        };
        let mut measured = Vec::with_capacity(legend.len());
        let mut width = 14;
        for (label, _) in &legend {
            let label_wide = wide(label);
            let mut size = Pt::default();
            GetTextExtentPoint32W(
                dc,
                label_wide.as_ptr(),
                (label_wide.len() - 1) as i32,
                &mut size,
            );
            measured.push(size.x);
            width += size.x + 30;
        }
        width += 6;
        let left = 6;
        let top = self.height - 63;
        rounded(
            dc,
            Rect {
                left,
                top,
                right: left + width,
                bottom: top + 28,
            },
            rgb(23, 25, 31),
        );
        let mut x = left + 10;
        for ((label, color), text_width) in legend.iter().zip(measured) {
            boxfill(
                dc,
                Rect {
                    left: x,
                    top: top + 9,
                    right: x + 10,
                    bottom: top + 19,
                },
                *color,
            );
            text(dc, x + 15, top + 5, label, rgb(229, 235, 237));
            x += text_width + 30;
        }
    }
    unsafe fn draw_claims(&self, dc: Hdc) {
        for claim in self.territory.claims() {
            let pts: Vec<Pt> = claim.polygon.iter().map(|&p| self.screen(p)).collect();
            if pts.len() < 3 {
                continue;
            }
            let selected = self.selected == Some(claim.to);
            let hash = self.countries[claim.to]
                .id
                .bytes()
                .fold(0u32, |v, b| v.wrapping_mul(31).wrapping_add(b as u32));
            let brush = CreateSolidBrush(if self.map_mode == 4 {
                self.diplomatic_color(claim.to)
            } else if selected {
                rgb(160, 115, 48)
            } else {
                rgb(
                    48 + hash % 64,
                    65 + (hash / 64) % 65,
                    60 + (hash / 4160) % 65,
                )
            });
            let pen = CreatePen(0, 2, rgb(240, 206, 123));
            let ob = SelectObject(dc, brush);
            let op = SelectObject(dc, pen);
            let n = pts.len() as i32;
            PolyPolygon(dc, pts.as_ptr(), &n, 1);
            SelectObject(dc, ob);
            SelectObject(dc, op);
            DeleteObject(brush);
            DeleteObject(pen);
        }
        if let Some(d) = &self.transfer {
            let pen = CreatePen(0, 3, rgb(255, 211, 100));
            let old = SelectObject(dc, pen);
            for (i, &p) in d.points.iter().enumerate() {
                let p = self.screen(p);
                if i == 0 {
                    MoveToEx(dc, p.x, p.y, null_mut());
                } else {
                    LineTo(dc, p.x, p.y);
                }
                boxfill(
                    dc,
                    Rect {
                        left: p.x - 3,
                        top: p.y - 3,
                        right: p.x + 4,
                        bottom: p.y + 4,
                    },
                    rgb(255, 211, 100),
                );
            }
            SelectObject(dc, old);
            DeleteObject(pen);
        }
    }
    unsafe fn fill_country_overlay(
        &self,
        dc: Hdc,
        source: Hdc,
        country: &Country,
        color: u32,
        alpha: u8,
    ) {
        let saved = SaveDC(dc);
        if BeginPath(dc) == 0 {
            RestoreDC(dc, saved);
            return;
        }
        for polygon in &country.polygons {
            for ring in polygon {
                if ring.len() < 3 {
                    continue;
                }
                let first = self.screen(ring[0]);
                MoveToEx(dc, first.x, first.y, null_mut());
                for &point in ring.iter().skip(1) {
                    let point = self.screen(point);
                    LineTo(dc, point.x, point.y);
                }
                CloseFigure(dc);
            }
        }
        if EndPath(dc) != 0 && SelectClipPath(dc, 1) != 0 {
            let top_left = self.screen(MapPoint {
                x: country.bounds[0],
                y: country.bounds[1],
            });
            let bottom_right = self.screen(MapPoint {
                x: country.bounds[2],
                y: country.bounds[3],
            });
            let left = top_left.x.clamp(0, self.width);
            let top = top_left.y.clamp(0, self.height);
            let right = bottom_right.x.clamp(0, self.width);
            let bottom = bottom_right.y.clamp(0, self.height);
            if right > left && bottom > top {
                SetPixel(source, 0, 0, color);
                let blend = Blend {
                    op: 0,
                    flags: 0,
                    alpha,
                    format: 0,
                };
                AlphaBlend(
                    dc,
                    left,
                    top,
                    right - left,
                    bottom - top,
                    source,
                    0,
                    0,
                    1,
                    1,
                    blend,
                );
            }
        }
        RestoreDC(dc, saved);
    }
    unsafe fn draw(&mut self, dc: Hdc) {
        let view_width = self.width;
        let view_height = self.height;
        if self.ensure_mapbuffer(dc) {
            self.width = self.map_width;
            self.height = self.map_height;
            if self.map_dirty {
                let map_dc = self.map_dc;
                let oldfont = SelectObject(map_dc, self.font);
                SetBkMode(map_dc, 1);
                let ratio = self.scale / self.map_render_scale;
                let ratio_outside_cache = !(0.5..=2.).contains(&ratio);
                let preview_ratio = ratio.clamp(0.5, 2.);
                let source_width = (view_width as f32 / preview_ratio).round() as i32;
                let source_height = (view_height as f32 / preview_ratio).round() as i32;
                let source_center_x = self.map_width as f32 / 2.
                    + (self.center.x - self.map_render_center.x) * self.map_render_scale;
                let source_center_y = self.map_height as f32 / 2.
                    + (self.center.y - self.map_render_center.y) * self.map_render_scale;
                let source_left = (source_center_x - source_width as f32 / 2.).round();
                let source_top = (source_center_y - source_height as f32 / 2.).round();
                let camera_outside_cache = source_left < 0.
                    || source_top < 0.
                    || source_left + source_width as f32 > self.map_width as f32
                    || source_top + source_height as f32 > self.map_height as f32;
                if self.map_content_dirty || ratio_outside_cache || camera_outside_cache {
                    self.draw_map_layer_in(map_dc, None);
                    self.map_render_center = self.center;
                    self.map_render_scale = self.scale;
                    self.map_content_dirty = false;
                } else if (self.scale - self.map_render_scale).abs() < 0.0001
                    && self.map_mode != 3
                    && !self.scroll_mapbuffer()
                {
                    self.draw_map_layer_in(map_dc, None);
                    self.map_render_center = self.center;
                    self.map_render_scale = self.scale;
                }
                SelectObject(map_dc, oldfont);
                self.map_dirty = false;
            }
            self.width = view_width;
            self.height = view_height;
            let ratio = (self.scale / self.map_render_scale).clamp(0.5, 2.);
            let source_width = (view_width as f32 / ratio)
                .round()
                .clamp(1., self.map_width as f32) as i32;
            let source_height = (view_height as f32 / ratio)
                .round()
                .clamp(1., self.map_height as f32) as i32;
            let source_center_x = self.map_width as f32 / 2.
                + (self.center.x - self.map_render_center.x) * self.map_render_scale;
            let source_center_y = self.map_height as f32 / 2.
                + (self.center.y - self.map_render_center.y) * self.map_render_scale;
            let source_left = (source_center_x - source_width as f32 / 2.)
                .round()
                .clamp(0., (self.map_width - source_width).max(0) as f32)
                as i32;
            let source_top = (source_center_y - source_height as f32 / 2.)
                .round()
                .clamp(0., (self.map_height - source_height).max(0) as f32)
                as i32;
            if source_width == view_width && source_height == view_height {
                BitBlt(
                    dc,
                    0,
                    0,
                    view_width,
                    view_height,
                    self.map_dc,
                    source_left,
                    source_top,
                    0x00CC0020,
                );
            } else {
                let old_mode = SetStretchBltMode(dc, 4);
                StretchBlt(
                    dc,
                    0,
                    0,
                    view_width,
                    view_height,
                    self.map_dc,
                    source_left,
                    source_top,
                    source_width,
                    source_height,
                    0x00CC0020,
                );
                if old_mode != 0 {
                    SetStretchBltMode(dc, old_mode);
                }
            }
        } else {
            self.draw_map_layer_in(dc, None);
        }
        self.draw_ui(dc);
    }
    unsafe fn scroll_mapbuffer(&mut self) -> bool {
        if (self.scale - self.map_render_scale).abs() >= 0.0001 {
            return false;
        }
        let dx =
            ((self.map_render_center.x - self.center.x) * self.map_render_scale).round() as i32;
        let dy =
            ((self.map_render_center.y - self.center.y) * self.map_render_scale).round() as i32;
        if dx == 0 && dy == 0 {
            return true;
        }
        if dx.abs() >= self.width || dy.abs() >= self.height {
            return false;
        }
        let region = CreateRectRgn(0, 0, 0, 0);
        if region.is_null() {
            return false;
        }
        let mut dirty = Rect::default();
        let scrolled = ScrollDC(self.map_dc, dx, dy, null(), null(), region, &mut dirty) != 0;
        if !scrolled || SelectClipRgn(self.map_dc, region) == 0 {
            DeleteObject(region);
            return false;
        }
        self.draw_map_layer_in(self.map_dc, Some(dirty));
        SelectClipRgn(self.map_dc, null_mut());
        DeleteObject(region);
        self.map_render_center = self.center;
        self.map_render_scale = self.scale;
        true
    }
    unsafe fn draw_map_layer_in(&mut self, dc: Hdc, clip: Option<Rect>) {
        boxfill(
            dc,
            Rect {
                left: 0,
                top: 0,
                right: self.width,
                bottom: self.height,
            },
            rgb(13, 28, 40),
        );
        self.map(dc);
        if self.map_mode == 3 {
            self.draw_terrain(dc);
        }
        SetPolyFillMode(dc, 1);
        let a = self.world(Pt { x: 0, y: 0 });
        let b = self.world(Pt {
            x: self.width,
            y: self.height,
        });
        let (clip_a, clip_b) = clip.map_or((a, b), |r| {
            (
                self.world(Pt {
                    x: r.left,
                    y: r.top,
                }),
                self.world(Pt {
                    x: r.right,
                    y: r.bottom,
                }),
            )
        });
        let (overlay_dc, overlay_bitmap) = if self.map_mode == 2 {
            (null_mut(), null_mut())
        } else {
            (CreateCompatibleDC(dc), CreateCompatibleBitmap(dc, 1, 1))
        };
        let overlay_old = if overlay_dc.is_null() || overlay_bitmap.is_null() {
            null_mut()
        } else {
            SelectObject(overlay_dc, overlay_bitmap)
        };
        #[link(name = "gdi32")]
        extern "system" {
            fn GetStockObject(i: i32) -> Handle;
        }
        for (i, c) in self.countries.iter().enumerate() {
            if c.bounds[2] < clip_a.x
                || c.bounds[3] < clip_a.y
                || c.bounds[0] > clip_b.x
                || c.bounds[1] > clip_b.y
            {
                continue;
            }
            let owner = self.territory.country_owner(i);
            let owner_country = &self.countries[owner];
            let selected = self.selected == Some(owner);
            let pen = CreatePen(
                0,
                if selected { 2 } else { 1 },
                if selected {
                    rgb(255, 219, 103)
                } else {
                    rgb(197, 210, 210)
                },
            );
            let oldpen = SelectObject(dc, pen);
            let fill_color = if self.map_mode == 1 {
                let income = self.states[owner].income_with_city_bonus(
                    self.diplomacy.income_modifier(&owner_country.id) as f64
                        + self.politics[owner].income_modifier(),
                    self.city_bonus(owner),
                );
                let score = (income + self.city_populations[owner] as f64 * 0.04).max(1.);
                let min_log = 50_000f64.log10();
                let max_log = 4_000_000f64.log10();
                let t = ((score.log10() - min_log) / (max_log - min_log)).clamp(0., 1.);
                Some(hsl_rgb(
                    (18. + t * 118.).round(),
                    (68. + t * 10.) / 100.,
                    (34. + t * 14.) / 100.,
                ))
            } else if self.map_mode == 4 {
                Some(self.diplomatic_color(owner))
            } else if self.map_mode == 3 {
                Some(hsl_rgb(150., 0.20, 0.32))
            } else if self.map_mode == 0 {
                Some(country_color(&owner_country.id))
            } else {
                None
            };
            if let Some(color) = fill_color {
                if !overlay_dc.is_null() && !overlay_bitmap.is_null() {
                    let zoom = self.scale as f64 / 80.;
                    let alpha = if zoom <= 0.7 {
                        128
                    } else if zoom >= 1.2 {
                        77
                    } else {
                        (128. - (zoom - 0.7) / 0.5 * 51.).round() as u8
                    };
                    self.fill_country_overlay(dc, overlay_dc, c, color, alpha);
                    if selected {
                        self.fill_country_overlay(dc, overlay_dc, c, rgb(255, 255, 255), 12);
                    }
                }
            }
            let oldbrush = SelectObject(dc, GetStockObject(5));
            for poly in &c.polygons {
                let mut pts = Vec::new();
                let mut counts = Vec::new();
                for ring in poly {
                    if ring.len() < 3 {
                        continue;
                    }
                    counts.push(ring.len() as i32);
                    pts.extend(ring.iter().map(|&p| self.screen(p)));
                }
                if !counts.is_empty() {
                    PolyPolygon(dc, pts.as_ptr(), counts.as_ptr(), counts.len() as i32);
                }
            }
            SelectObject(dc, oldbrush);
            SelectObject(dc, oldpen);
            DeleteObject(pen);
        }
        if !overlay_dc.is_null() {
            if !overlay_old.is_null() {
                SelectObject(overlay_dc, overlay_old);
            }
            DeleteDC(overlay_dc);
        }
        if !overlay_bitmap.is_null() {
            DeleteObject(overlay_bitmap);
        }
        self.draw_claims(dc);
        if self.scale < 16. {
            let mut occupied: Vec<Rect> = Vec::new();
            for &i in &self.country_label_order {
                let c = &self.countries[i];
                if c.bounds[2] - c.bounds[0] < 9. / self.scale * 8. {
                    continue;
                }
                let p = self.screen(c.label);
                let owner_country = &self.countries[self.territory.country_owner(i)];
                let label = country_label(owner_country);
                let w = wide(label);
                let mut size = Pt::default();
                GetTextExtentPoint32W(dc, w.as_ptr(), (w.len() - 1) as i32, &mut size);
                let rect = Rect {
                    left: p.x - size.x / 2,
                    top: p.y - size.y / 2,
                    right: p.x + (size.x + 1) / 2,
                    bottom: p.y + (size.y + 1) / 2,
                };
                if rect.left < 0
                    || rect.top < 42
                    || rect.right > self.width
                    || rect.bottom > self.height - 30
                    || (self.selected.is_some() && rect.right > self.width - 278)
                    || occupied.iter().any(|r| {
                        rect.left < r.right + 4
                            && rect.right > r.left - 4
                            && rect.top < r.bottom + 3
                            && rect.bottom > r.top - 3
                    })
                {
                    continue;
                }
                if clip.is_none_or(|r| {
                    rect.left < r.right
                        && rect.right > r.left
                        && rect.top < r.bottom
                        && rect.bottom > r.top
                }) {
                    text(dc, rect.left, rect.top, label, rgb(240, 241, 222));
                }
                occupied.push(rect);
            }
        } else {
            let pen = CreatePen(0, 1, rgb(255, 220, 125));
            let brush = CreateSolidBrush(rgb(255, 220, 125));
            let op = SelectObject(dc, pen);
            let ob = SelectObject(dc, brush);
            let zoom = self.scale as f64 / 80.;
            let dot_population = if self.pending_build.is_some() {
                0
            } else if zoom < 0.25 {
                u32::MAX
            } else if zoom < 0.4 {
                5_000_000
            } else if zoom < 0.6 {
                1_000_000
            } else if zoom < 0.9 {
                500_000
            } else if zoom < 1.3 {
                100_000
            } else {
                50_000
            };
            let label_population = if zoom < 0.35 {
                u32::MAX
            } else if zoom < 0.5 {
                5_000_000
            } else if zoom < 0.7 {
                1_000_000
            } else if zoom < 1.0 {
                500_000
            } else if zoom < 1.5 {
                100_000
            } else {
                50_000
            };
            let mut labels: Vec<Rect> = Vec::new();
            for &index in &self.city_draw_order {
                let c = &self.cities[index];
                if c.population < dot_population
                    || c.point.x < a.x
                    || c.point.x > b.x
                    || c.point.y < a.y
                    || c.point.y > b.y
                {
                    continue;
                }
                let p = self.screen(c.point);
                let radius = (1.5 + (c.population as f64 / 50_000.).log10().max(0.) * 0.7)
                    .round()
                    .clamp(2., 5.) as i32;
                if clip.is_none_or(|r| {
                    p.x + radius >= r.left
                        && p.x - radius <= r.right
                        && p.y + radius >= r.top
                        && p.y - radius <= r.bottom
                }) {
                    Ellipse(
                        dc,
                        p.x - radius,
                        p.y - radius,
                        p.x + radius + 1,
                        p.y + radius + 1,
                    );
                }
                if c.population >= label_population {
                    let label = city_label(c);
                    let measured = wide(label);
                    let mut size = Pt::default();
                    GetTextExtentPoint32W(
                        dc,
                        measured.as_ptr(),
                        (measured.len() - 1) as i32,
                        &mut size,
                    );
                    let rect = Rect {
                        left: p.x - size.x / 2,
                        top: p.y - size.y - 2,
                        right: p.x + (size.x + 1) / 2,
                        bottom: p.y - 2,
                    };
                    if rect.left >= 0
                        && rect.right < self.width - 10
                        && rect.top >= 42
                        && rect.bottom < self.height - 30
                        && !labels.iter().any(|r| {
                            rect.left < r.right + 14
                                && rect.right > r.left - 14
                                && rect.top < r.bottom + 3
                                && rect.bottom > r.top - 3
                        })
                    {
                        if clip.is_none_or(|r| {
                            rect.left < r.right
                                && rect.right > r.left
                                && rect.top < r.bottom
                                && rect.bottom > r.top
                        }) {
                            text(dc, rect.left, rect.top, label, rgb(255, 240, 198));
                        }
                        labels.push(rect);
                    }
                }
            }
            SelectObject(dc, ob);
            SelectObject(dc, op);
            DeleteObject(brush);
            DeleteObject(pen);
        }
        if self.scale >= 12. {
            for record in self.placements.records() {
                if let Some(city) = self.cities.get(record.city) {
                    let p = self.screen(city.point);
                    if p.x >= 0 && p.x < self.width && p.y >= 40 && p.y < self.height - 29 {
                        boxfill(
                            dc,
                            Rect {
                                left: p.x - 3,
                                top: p.y - 3,
                                right: p.x + 4,
                                bottom: p.y + 4,
                            },
                            rgb(91, 218, 219),
                        );
                    }
                }
            }
        }
    }
    unsafe fn draw_ui(&mut self, dc: Hdc) {
        let fg = rgb(229, 235, 237);
        let muted = rgb(157, 181, 190);
        boxfill(
            dc,
            Rect {
                left: 0,
                top: 0,
                right: self.width,
                bottom: 40,
            },
            rgb(23, 36, 45),
        );
        text(dc, 14, 9, "SOVEREIGN", rgb(241, 199, 116));
        text(
            dc,
            145,
            9,
            &format!("Напряжённость: {:.0}%", self.diplomacy.world_tension()),
            muted,
        );
        if !self.menu && self.player.is_none() && self.selected.is_none() {
            let x = (self.width / 2 - 155).max(0);
            boxfill(
                dc,
                Rect {
                    left: x,
                    top: 48,
                    right: x + 310,
                    bottom: 85,
                },
                rgb(24, 39, 48),
            );
            text(dc, x + 12, 56, "Выберите страну на карте", fg);
        }
        if !self.menu {
            self.draw_country_hud(dc);
        }
        if let Some(i) = self.selected {
            let x = self.width - 278;
            let s = &self.states[i];
            if let Some(d) = &self.transfer {
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 395,
                    },
                    rgb(24, 39, 48),
                );
                text(dc, x + 12, 52, "Передача территории", rgb(241, 199, 116));
                text(
                    dc,
                    x + 12,
                    85,
                    &format!(
                        "{} → {}",
                        country_label(&self.countries[d.from]),
                        country_label(&self.countries[d.to])
                    ),
                    fg,
                );
                text(dc, x + 12, 120, "Нажимайте точки на карте", muted);
                text(dc, x + 12, 148, "ПКМ — убрать точку", muted);
                text(dc, x + 12, 180, &format!("Точек: {}", d.points.len()), fg);
                for (y, label) in [(270, "Подтвердить"), (315, "Отмена")] {
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 35,
                        },
                        rgb(39, 58, 68),
                    );
                    text(dc, x + 15, y + 7, label, fg);
                }
                text(dc, x + 12, 358, &self.status, muted);
            } else if self.player.is_none() {
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 260,
                    },
                    rgb(24, 39, 48),
                );
                text(
                    dc,
                    x + 12,
                    52,
                    country_label(&self.countries[i]),
                    rgb(241, 199, 116),
                );
                text(dc, x + 12, 90, "Выбор страны", fg);
                text(
                    dc,
                    x + 12,
                    120,
                    &format!("Стабильность: {:.0}%", s.stability),
                    muted,
                );
                text(
                    dc,
                    x + 12,
                    150,
                    &format!("Казна: {:.0} млн", s.treasury / 1e6),
                    muted,
                );
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 195,
                        right: self.width - 8,
                        bottom: 240,
                    },
                    rgb(54, 78, 66),
                );
                text(dc, x + 18, 207, "Играть за эту страну", fg);
            } else if self.show_objectives && self.player == Some(i) {
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 480,
                    },
                    rgb(24, 39, 48),
                );
                text(dc, x + 12, 52, "Задачи развития", rgb(241, 199, 116));
                if let Some(o) = self.objectives.as_ref() {
                    let count = self.trade_count(i);
                    for (j, row) in o.rows(s, count).iter().enumerate() {
                        let y = 100 + j as i32 * 65;
                        boxfill(
                            dc,
                            Rect {
                                left: x + 8,
                                top: y,
                                right: self.width - 8,
                                bottom: y + 60,
                            },
                            if row.complete {
                                rgb(47, 73, 59)
                            } else {
                                rgb(39, 58, 68)
                            },
                        );
                        let title = locale::translate(row.title, english());
                        let mut lines = vec![String::new()];
                        for word in title.split_whitespace() {
                            let line = lines.last_mut().unwrap();
                            if !line.is_empty()
                                && line.chars().count() + 1 + word.chars().count() > 27
                            {
                                lines.push(word.to_owned());
                            } else {
                                if !line.is_empty() {
                                    line.push(' ');
                                }
                                line.push_str(word);
                            }
                        }
                        for (k, line) in lines.iter().take(2).enumerate() {
                            text(dc, x + 15, y + k as i32 * 19 + 1, line, fg);
                        }
                        let detail = format!(
                            "{:.0}%  +{:.0} оч.  +{:.0} млн",
                            row.progress * 100.,
                            row.reward_points,
                            row.reward_treasury / 1e6
                        );
                        text(dc, x + 15, y + 39, &detail, muted);
                        if !row.complete && row.progress > 0. {
                            boxfill(
                                dc,
                                Rect {
                                    left: x + 8,
                                    top: y + 57,
                                    right: x
                                        + 8
                                        + ((self.width - x - 16) as f64 * row.progress) as i32,
                                    bottom: y + 60,
                                },
                                rgb(115, 161, 119),
                            );
                        }
                    }
                }
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 430,
                        right: self.width - 8,
                        bottom: 465,
                    },
                    rgb(54, 78, 66),
                );
                text(dc, x + 15, 437, "Вернуться к управлению", fg);
            } else if self.show_crises && self.player == Some(i) {
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 480,
                    },
                    rgb(24, 39, 48),
                );
                text(dc, x + 12, 52, "Переговоры", rgb(241, 199, 116));
                let id = &self.countries[i].id;
                let pending: Vec<_> = self
                    .crises
                    .iter()
                    .filter(|c| c.resolution.is_none() && (c.proposer == *id || c.recipient == *id))
                    .take(5)
                    .collect();
                if pending.is_empty() {
                    text(dc, x + 12, 110, "Нет активных предложений", muted);
                }
                for (j, c) in pending.iter().enumerate() {
                    let y = 110 + j as i32 * 30;
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 27,
                        },
                        if self.active_crisis == Some(c.id) {
                            rgb(65, 82, 65)
                        } else {
                            rgb(39, 58, 68)
                        },
                    );
                    let other = if c.proposer == *id {
                        &c.recipient
                    } else {
                        &c.proposer
                    };
                    text(dc, x + 15, y + 4, &format!("{}  #{}", other, c.id), fg);
                }
                if let Some(c) = self
                    .active_crisis
                    .and_then(|n| self.crises.get(n))
                    .filter(|c| c.resolution.is_none())
                {
                    let demand = match c.demand {
                        Demand::TradeAgreement => "Торговое соглашение",
                        Demand::LiftSanctions => "Снятие санкций",
                        Demand::Territory { .. } => "Передача участка",
                    };
                    text(dc, x + 12, 270, demand, fg);
                    text(
                        dc,
                        x + 12,
                        290,
                        &format!("Осталось часов: {}", c.deadline.saturating_sub(self.hours)),
                        muted,
                    );
                    if c.recipient == *id {
                        for (j, label) in ["Принять", "Отклонить", "Встречное предложение"]
                            .iter()
                            .enumerate()
                        {
                            let y = 310 + j as i32 * 35;
                            boxfill(
                                dc,
                                Rect {
                                    left: x + 8,
                                    top: y,
                                    right: self.width - 8,
                                    bottom: y + 30,
                                },
                                rgb(39, 58, 68),
                            );
                            text(dc, x + 15, y + 4, label, fg);
                        }
                    } else {
                        text(dc, x + 12, 325, "Ожидание ответа", muted);
                    }
                }
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 420,
                        right: self.width - 8,
                        bottom: 455,
                    },
                    rgb(54, 78, 66),
                );
                text(dc, x + 15, 427, "Вернуться к управлению", fg);
            } else if self.show_economy && self.player == Some(i) {
                let view = EconomyView::new(
                    s,
                    &self.politics[i],
                    &self.diplomacy,
                    &self.countries[i].id,
                    0.,
                    0.,
                    self.city_bonus(i),
                );
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 520,
                    },
                    rgb(24, 39, 48),
                );
                text(
                    dc,
                    x + 12,
                    52,
                    country_label(&self.countries[i]),
                    rgb(241, 199, 116),
                );
                text(dc, x + 12, 80, "Экономический отчёт", fg);
                for (j, (label, value)) in view.rows(english()).iter().enumerate() {
                    let y = 112 + j as i32 * 22;
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 21,
                        },
                        if j % 2 == 0 {
                            rgb(39, 58, 68)
                        } else {
                            rgb(31, 47, 56)
                        },
                    );
                    text(dc, x + 14, y + 3, label, muted);
                    let value = locale::translate(value, english());
                    let w = wide(&value);
                    let mut size = Pt::default();
                    GetTextExtentPoint32W(dc, w.as_ptr(), (w.len() - 1) as i32, &mut size);
                    text(dc, self.width - 15 - size.x, y + 3, &value, fg);
                }
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 420,
                        right: self.width - 8,
                        bottom: 460,
                    },
                    rgb(54, 78, 66),
                );
                text(dc, x + 15, 430, "Постройки и законы", fg);
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 475,
                        right: self.width - 8,
                        bottom: 510,
                    },
                    rgb(39, 58, 68),
                );
                text(dc, x + 15, 482, "Госуслуги", fg);
            } else if let Some(city) = self.inspect_city {
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 400,
                    },
                    rgb(24, 39, 48),
                );
                text(
                    dc,
                    x + 12,
                    52,
                    city_label(&self.cities[city]),
                    rgb(241, 199, 116),
                );
                text(
                    dc,
                    x + 12,
                    90,
                    &format!("Население: {}", self.cities[city].population),
                    fg,
                );
                text(
                    dc,
                    x + 12,
                    120,
                    if self.city_build_mode {
                        "Строительство / Снос ▾"
                    } else {
                        "Снос / Строительство ▾"
                    },
                    muted,
                );
                let view = EconomyView::new(
                    &self.states[self.player.unwrap()],
                    &self.politics[self.player.unwrap()],
                    &self.diplomacy,
                    &self.countries[self.player.unwrap()].id,
                    0.,
                    0.,
                    self.city_bonus(self.player.unwrap()),
                );
                for option in view.building_options(english()) {
                    let y = 150 + option.kind as i32 * 30;
                    let count = self
                        .placements
                        .records()
                        .iter()
                        .filter(|r| r.city == city && r.kind == option.kind)
                        .count();
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 27,
                        },
                        rgb(39, 58, 68),
                    );
                    let label = if self.city_build_mode {
                        format!("{}  {:.0}M", option.name, option.cost / 1e6)
                    } else {
                        format!("{}  ({})", option.name, count)
                    };
                    text(
                        dc,
                        x + 15,
                        y + 4,
                        &label,
                        if self.city_build_mode && (!option.affordable || option.at_limit) {
                            muted
                        } else {
                            fg
                        },
                    );
                }
                text(dc, x + 12, 312, &self.status, muted);
                text(dc, x + 12, 350, "Esc — закрыть", muted);
            } else if self.show_politics && self.player == Some(i) {
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 390,
                    },
                    rgb(24, 39, 48),
                );
                text(
                    dc,
                    x + 12,
                    52,
                    country_label(&self.countries[i]),
                    rgb(241, 199, 116),
                );
                text(dc, x + 12, 90, "Политические партии", fg);
                text(dc, x + 12, 120, "P — вернуться к экономике", muted);
                text(dc, x + 12, 170, "Кампания стоит 100 очков", muted);
                if let Some(ruler) = self.politics[i]
                    .parties
                    .iter()
                    .find(|p| p.id == self.politics[i].ruling_id)
                {
                    text(dc, x + 12, 140, &format!("Власть: {}", ruler.name), muted);
                }
                for (j, party) in self.politics[i].parties.iter().enumerate() {
                    let y = 208 + j as i32 * 30;
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 27,
                        },
                        rgb(39, 58, 68),
                    );
                    text(
                        dc,
                        x + 15,
                        y + 4,
                        &format!("{}  {:.1}%", party.name, party.support),
                        fg,
                    );
                }
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 350,
                        right: self.width - 8,
                        bottom: 377,
                    },
                    rgb(39, 58, 68),
                );
                text(
                    dc,
                    x + 15,
                    354,
                    "Референдум (250)",
                    if self.politics[i].referendum_available() && s.points >= 250. {
                        fg
                    } else {
                        muted
                    },
                );
                text(dc, x + 12, 380, &self.status, muted);
            } else if let Some(player) = self.player.filter(|&p| p != i) {
                let a = &self.countries[player].id;
                let b = &self.countries[i].id;
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 645,
                    },
                    rgb(24, 39, 48),
                );
                text(
                    dc,
                    x + 12,
                    52,
                    country_label(&self.countries[i]),
                    rgb(241, 199, 116),
                );
                text(dc, x + 12, 80, &self.countries[i].id, muted);
                text(
                    dc,
                    x + 12,
                    110,
                    &format!("Отношения: {:.0}", self.diplomacy.relation(a, b)),
                    fg,
                );
                text(dc, x + 12, 140, "Дипломатия", rgb(241, 199, 116));
                let trade = self.diplomacy.has_trade(a, b);
                let sanctions = self.diplomacy.has_sanctions(a, b);
                for (j, name) in [
                    "Улучшить отношения (15)",
                    "Ухудшить отношения (10)",
                    if trade {
                        "Закрыть торговлю"
                    } else {
                        "Торговля (15)"
                    },
                    if sanctions {
                        "Снять санкции"
                    } else {
                        "Санкции (15)"
                    },
                    if self.diplomacy.is_allied(a, b) {
                        "Расторгнуть союз"
                    } else {
                        "Союз (25)"
                    },
                ]
                .iter()
                .enumerate()
                {
                    let y = 208 + j as i32 * 30;
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 27,
                        },
                        rgb(39, 58, 68),
                    );
                    text(dc, x + 15, y + 4, name, fg);
                }
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 365,
                        right: self.width - 8,
                        bottom: 392,
                    },
                    rgb(99, 51, 49),
                );
                text(
                    dc,
                    x + 15,
                    369,
                    if self.diplomacy.has_conflict(a, b) {
                        "Заключить перемирие"
                    } else {
                        "Объявить войну"
                    },
                    fg,
                );
                if self.diplomacy.has_sanctions(b, a) {
                    text(dc, x + 12, 170, "Санкции против вас", rgb(230, 153, 125));
                }
                for (y, label) in [(400, "Передать участок"), (440, "Запросить участок")]
                {
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 35,
                        },
                        rgb(39, 58, 68),
                    );
                    text(dc, x + 15, y + 7, label, fg);
                }
                for (y, label) in [
                    (490, "Предложить торговлю"),
                    (530, "Запросить снятие санкций"),
                ] {
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 35,
                        },
                        rgb(39, 58, 68),
                    );
                    text(dc, x + 15, y + 7, label, fg);
                }
                text(dc, x + 12, 570, &self.status, muted);
                boxfill(
                    dc,
                    Rect {
                        left: x + 8,
                        top: 600,
                        right: self.width - 8,
                        bottom: 635,
                    },
                    rgb(39, 58, 68),
                );
                text(dc, x + 15, 607, "Переговоры", fg);
            } else {
                boxfill(
                    dc,
                    Rect {
                        left: x,
                        top: 40,
                        right: self.width,
                        bottom: 630,
                    },
                    rgb(24, 39, 48),
                );
                text(
                    dc,
                    x + 12,
                    52,
                    country_label(&self.countries[i]),
                    rgb(241, 199, 116),
                );
                text(dc, x + 12, 80, &format!("Очки: {:.1}", s.points), fg);
                text(
                    dc,
                    x + 12,
                    103,
                    &format!("Стабильность: {:.0}%", s.stability),
                    fg,
                );
                text(
                    dc,
                    x + 12,
                    126,
                    &format!("Казна: {:.0} млн", s.treasury / 1e6),
                    fg,
                );
                text(
                    dc,
                    x + 12,
                    149,
                    &format!(
                        "Доход: {:.2} млн/д",
                        s.income_with_city_bonus(
                            self.diplomacy.income_modifier(&self.countries[i].id) as f64
                                + self.politics[i].income_modifier(),
                            self.city_bonus(i),
                        ) / 1e6
                    ),
                    muted,
                );
                text(dc, x + 12, 180, "Постройки", rgb(241, 199, 116));
                let view = EconomyView::new(
                    s,
                    &self.politics[i],
                    &self.diplomacy,
                    &self.countries[i].id,
                    0.,
                    0.,
                    self.city_bonus(i),
                );
                for (j, option) in view.building_options(english()).iter().enumerate() {
                    let y = 208 + j as i32 * 30;
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 27,
                        },
                        rgb(39, 58, 68),
                    );
                    text(
                        dc,
                        x + 15,
                        y + 4,
                        &format!("{}  ({})", option.name, option.count),
                        if option.affordable && !option.at_limit {
                            fg
                        } else {
                            muted
                        },
                    );
                }
                text(
                    dc,
                    x + 12,
                    365,
                    if self.show_manpower {
                        "Людские ресурсы ▾"
                    } else {
                        "Экономические законы ▾"
                    },
                    rgb(241, 199, 116),
                );
                let laws = if self.show_manpower {
                    [
                        "Только волонтёры",
                        "Ограниченный призыв",
                        "Всеобщий призыв",
                        "Продлённая служба",
                        "Тотальная мобилизация",
                    ]
                } else {
                    [
                        "Вольная экономика",
                        "Регулируемый рынок",
                        "Госкапитализм",
                        "Плановая экономика",
                        "Военная экономика",
                    ]
                };
                let current = if self.show_manpower {
                    s.manpower_tier
                } else {
                    s.economy_tier
                };
                for (j, name) in laws.iter().enumerate() {
                    let y = 410 + j as i32 * 30;
                    let tier = (j + 1) as u8;
                    let available = current.abs_diff(tier) == 1 && s.points >= 150. * tier as f64;
                    let color = if tier == current {
                        rgb(65, 82, 65)
                    } else if available {
                        rgb(39, 58, 68)
                    } else {
                        rgb(31, 47, 56)
                    };
                    boxfill(
                        dc,
                        Rect {
                            left: x + 8,
                            top: y,
                            right: self.width - 8,
                            bottom: y + 27,
                        },
                        color,
                    );
                    text(
                        dc,
                        x + 15,
                        y + 4,
                        &format!("{}. {}", tier, name),
                        if available || tier == current {
                            fg
                        } else {
                            muted
                        },
                    );
                }
                text(
                    dc,
                    x + 12,
                    570,
                    &format!("Призывники: {:.0}", s.manpower),
                    muted,
                );
                text(dc, x + 12, 598, &self.status, muted);
            }
        }
        boxfill(
            dc,
            Rect {
                left: 0,
                top: self.height - 29,
                right: self.width,
                bottom: self.height,
            },
            rgb(23, 36, 45),
        );
        let mode_width = if self.width >= 1100 { 62 } else { 42 };
        let mode_labels = if english() {
            if self.width >= 1100 {
                ["Politics", "Physical", "Dipl.", "Economy", "Terrain"]
            } else {
                ["Pol.", "Phys.", "Dipl.", "Eco.", "Terr."]
            }
        } else {
            ["Полит.", "Физ.", "Дипл.", "Экон.", "Рельеф"]
        };
        let modes = [0, 2, 4, 1, 3];
        for (index, label) in mode_labels.iter().enumerate() {
            let left = 6 + index as i32 * (mode_width + 3);
            let active = modes[index] == self.map_mode;
            rounded(
                dc,
                Rect {
                    left,
                    top: self.height - 27,
                    right: left + mode_width,
                    bottom: self.height - 3,
                },
                if active {
                    rgb(70, 60, 43)
                } else {
                    rgb(36, 39, 46)
                },
            );
            text(
                dc,
                left + 5,
                self.height - 25,
                label,
                if active { rgb(214, 181, 109) } else { muted },
            );
        }
        self.draw_map_legend(dc);
        let hover = self
            .hover
            .map(|i| country_label(&self.countries[i]))
            .unwrap_or("");
        if self.map_mode == 3 {
            let terrain_name = match terrain::classify(self.center.x - 180., 90. - self.center.y) {
                terrain::Terrain::Plains => "Рельеф · равнины",
                terrain::Terrain::Hills => "Рельеф · холмы",
                terrain::Terrain::Mountains => "Рельеф · горы",
            };
            text(dc, 340, 9, terrain_name, muted);
        } else if self.width >= 1100 {
            if self.map_mode == 1 {
                if let Some(i) = self.hover {
                    let i = self.territory.country_owner(i);
                    let income = self.daily_income(i) / 1_000_000.;
                    let population = self.city_populations[i] as f64 / 1_000_000.;
                    let details = if english() {
                        format!("{hover} · ${income:.2}M/day · {population:.1}M people")
                    } else {
                        format!("{hover} · {income:.2} млн/д · {population:.1} млн чел.")
                    };
                    text(dc, 340, 9, &details, muted);
                }
            } else if self.map_mode == 4 {
                if let (Some(player), Some(i)) = (self.player, self.hover) {
                    let i = self.territory.country_owner(i);
                    let status = if player == i {
                        "Выбрана"
                    } else if self
                        .diplomacy
                        .has_conflict(&self.countries[player].id, &self.countries[i].id)
                    {
                        "Война"
                    } else if self
                        .diplomacy
                        .is_allied(&self.countries[player].id, &self.countries[i].id)
                    {
                        "Союз"
                    } else if self
                        .diplomacy
                        .has_sanctions(&self.countries[player].id, &self.countries[i].id)
                        || self
                            .diplomacy
                            .has_sanctions(&self.countries[i].id, &self.countries[player].id)
                    {
                        "Санкции"
                    } else if self
                        .diplomacy
                        .has_trade(&self.countries[player].id, &self.countries[i].id)
                    {
                        "Торговля"
                    } else {
                        "Нейтралитет"
                    };
                    text(
                        dc,
                        340,
                        9,
                        &format!("{hover} · {}", locale::translate(status, english())),
                        muted,
                    );
                }
            } else if !hover.is_empty() {
                text(dc, 340, 9, hover, muted);
            }
        }
        let (date_left, pause_left, pause_width, speed_left, speed_width) = self.footer_controls();
        let date = sim::date(self.hours);
        let date_label = if self.width >= 1100 {
            date.as_str()
        } else {
            date.split_whitespace().next().unwrap_or(&date)
        };
        text(dc, date_left, self.height - 25, date_label, fg);
        rounded(
            dc,
            Rect {
                left: pause_left,
                top: self.height - 27,
                right: pause_left + pause_width,
                bottom: self.height - 3,
            },
            rgb(39, 58, 68),
        );
        text(
            dc,
            pause_left + 6,
            self.height - 25,
            if self.paused {
                "Пуск"
            } else {
                "Пауза"
            },
            fg,
        );
        for j in 0..5 {
            let left = speed_left + j * (speed_width + 3);
            rounded(
                dc,
                Rect {
                    left,
                    top: self.height - 27,
                    right: left + speed_width,
                    bottom: self.height - 3,
                },
                if self.speed == j as usize {
                    rgb(70, 60, 43)
                } else {
                    rgb(36, 39, 46)
                },
            );
            text(dc, left + 6, self.height - 25, &format!("{}", j + 1), fg);
        }
        if self.width >= 900 {
            let layout = self.toolbar_layout();
            let mut x = self.width - layout.iter().map(|v| v.2).sum::<i32>();
            for &(action, label, width) in layout {
                boxfill(
                    dc,
                    Rect {
                        left: x + 2,
                        top: self.height - 27,
                        right: x + width - 2,
                        bottom: self.height - 3,
                    },
                    if action == 7
                        && self.player.is_some_and(|i| {
                            self.crises.iter().any(|c| {
                                c.resolution.is_none() && c.recipient == self.countries[i].id
                            })
                        })
                    {
                        rgb(65, 82, 65)
                    } else {
                        rgb(39, 58, 68)
                    },
                );
                text(dc, x + 6, self.height - 26, label, fg);
                x += width;
            }
        }
        if self.show_overview && !self.menu {
            self.draw_overview(dc);
        }
        if !self.menu {
            for (i, (_, message)) in self.feed.iter().enumerate() {
                let y = (self.height - 165 + i as i32 * 32).max(50);
                boxfill(
                    dc,
                    Rect {
                        left: 12,
                        top: y,
                        right: 310,
                        bottom: y + 30,
                    },
                    rgb(24, 39, 48),
                );
                text(dc, 22, y + 4, message, rgb(241, 199, 116));
            }
        }
        if self.menu {
            let x = self.width / 2;
            let y = self.height / 2;
            boxfill(
                dc,
                Rect {
                    left: x - 195,
                    top: y - 145,
                    right: x + 195,
                    bottom: y + 250,
                },
                rgb(24, 39, 48),
            );
            text(dc, x - 160, y - 95, "SOVEREIGN", rgb(241, 199, 116));
            text(dc, x - 160, y - 62, "Государственная стратегия", fg);
            for (offset, label) in [
                (-35, "Новая игра"),
                (10, "Загрузить игру"),
                (55, "Автосохранение"),
                (100, "Язык / Language: RU / EN"),
                (145, "Импорт веб-сохранения"),
            ] {
                boxfill(
                    dc,
                    Rect {
                        left: x - 160,
                        top: y + offset,
                        right: x + 160,
                        bottom: y + offset + 40,
                    },
                    rgb(39, 58, 68),
                );
                text(dc, x - 145, y + offset + 9, label, fg);
            }
            text(
                dc,
                x - 160,
                y + 210,
                if self.status.is_empty() {
                    "Enter — новая игра   F9 — загрузить"
                } else {
                    &self.status
                },
                muted,
            );
        }
    }
    fn import_web_save(&mut self, path: &Path) {
        let imported = match std::fs::read(path)
            .map_err(|e| e.to_string())
            .and_then(|bytes| crate::web_import::import(&bytes, &self.countries, &self.cities))
        {
            Ok(imported) => imported,
            Err(error) => {
                self.status = format!("Ошибка импорта: {error}");
                return;
            }
        };
        self.states = imported.states;
        self.politics = imported.politics;
        self.diplomacy = imported.diplomacy;
        self.placements = imported.placements;
        self.territory = imported.territory;
        self.refresh_city_populations();
        self.civic = self.civic_defaults.clone();
        self.hours = imported.hours;
        self.player = Some(imported.player);
        self.selected = Some(imported.player);
        self.objectives = Some(Objectives::new_with_income(
            &self.countries[imported.player].id,
            &self.states[imported.player],
            self.daily_income(imported.player),
        ));
        self.archived_objectives.clear();
        self.fraction = 0.;
        self.speed = 0;
        self.paused = false;
        self.show_overview = true;
        self.show_objectives = false;
        self.show_crises = false;
        self.show_politics = false;
        self.show_economy = false;
        self.transfer = None;
        self.active_crisis = None;
        self.pending_build = None;
        self.inspect_city = None;
        self.panel_scroll = 0;
        self.menu = false;
        self.last = Instant::now();
        self.last_autosave = Instant::now();
        self.notify("Веб-сохранение импортировано");
        for warning in imported.warnings {
            self.feed.push_front((Instant::now(), warning));
            self.feed.truncate(4);
        }
    }
    fn autosave_path(&self) -> PathBuf {
        self.save_path
            .with_file_name("sovereign-native-autosave.sav")
    }
    fn autosave(&mut self) {
        self.last_autosave = Instant::now();
        self.save_to(self.autosave_path(), false);
    }
    fn save(&mut self) {
        self.save_to(self.save_path.clone(), true);
    }
    fn save_to(&mut self, path: PathBuf, notice: bool) {
        use std::io::Write;
        let Some(player) = self.player else {
            self.status = "Выберите страну".into();
            return;
        };
        let result = (|| -> std::io::Result<()> {
            let temp = path.with_extension(format!("{}.tmp", std::process::id()));
            let file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp)?;
            drop(file);
            let result = (|| {
                sim::save(&temp, self.hours, player, &self.states)?;
                let mut file = std::fs::OpenOptions::new().append(true).open(&temp)?;
                let objectives = self
                    .objectives
                    .as_ref()
                    .ok_or_else(|| std::io::Error::other("Нет задач страны"))?;
                file.write_all(&crate::snapshot::encode_profile(
                    &self.diplomacy,
                    &self.politics,
                    &self.placements,
                    &self.states,
                    &self.territory,
                    &self.crises,
                    objectives,
                    &self.civic,
                    &self.archived_objectives,
                ))?;
                file.sync_all()?;
                drop(file);
                std::fs::rename(&temp, &path)
            })();
            if result.is_err() {
                let _ = std::fs::remove_file(&temp);
            }
            result
        })();
        match result {
            Ok(()) if notice => self.status = "Игра сохранена".into(),
            Err(e) => self.status = format!("Ошибка: {e}"),
            _ => (),
        }
    }
    fn load(&mut self) {
        self.load_from(self.save_path.clone());
    }
    fn load_from(&mut self, path: PathBuf) {
        if let Some((hours, i, mut states)) = sim::load(&path, self.states.len()) {
            let bytes = std::fs::read(&path).unwrap_or_default();
            let offset = 20 + self.states.len() * 46;
            let tail = bytes.get(offset..).unwrap_or_default();
            let (d, p, placements, territory, crises, objectives, civic, archived) = if let Some(
                data,
            ) =
                crate::snapshot::decode_profile(tail, &self.countries, &self.cities, &mut states)
            {
                data
            } else if tail.is_empty() || Diplomacy::decode(tail).is_some() {
                (
                    Diplomacy::decode(tail).unwrap_or_default(),
                    self.countries
                        .iter()
                        .map(|c| Politics::new(&c.id, 0))
                        .collect(),
                    Placements::default(),
                    Territory::default(),
                    CrisisManager::default(),
                    None,
                    None,
                    Vec::new(),
                )
            } else {
                self.status = "Сохранение повреждено".into();
                return;
            };
            if objectives
                .as_ref()
                .is_some_and(|o| o.country() != self.countries[i].id)
            {
                self.status = "Сохранение повреждено".into();
                return;
            }
            self.objectives = Some(
                objectives.unwrap_or_else(|| Objectives::new(&self.countries[i].id, &states[i])),
            );
            self.archived_objectives = archived;
            self.feed.clear();
            self.show_objectives = false;
            self.show_overview = false;
            self.civic = civic.unwrap_or_else(|| self.civic_defaults.clone());
            self.diplomacy = d;
            self.politics = p;
            self.placements = placements;
            self.territory = territory;
            self.refresh_city_populations();
            self.crises = crises;
            self.show_crises = false;
            self.active_crisis = None;
            self.transfer = None;
            self.pending_build = None;
            self.inspect_city = None;
            self.show_politics = false;
            self.show_economy = false;
            self.hours = hours;
            self.player = Some(i);
            self.selected = Some(i);
            self.states = states;
            self.fraction = 0.;
            self.last_autosave = Instant::now();
            self.status = "Игра загружена".into();
        } else {
            self.status = "Сохранение не найдено или повреждено".into();
        }
    }
}

fn coords(l: Lparam) -> Pt {
    Pt {
        x: (l as u16 as i16) as i32,
        y: ((l >> 16) as u16 as i16) as i32,
    }
}
unsafe extern "system" fn window_proc(h: Hwnd, m: u32, w: Wparam, l: Lparam) -> isize {
    match m {
        0x0024 => {
            let limits = &mut *(l as *mut MinMaxInfo);
            limits.min_track = Pt { x: 940, y: 700 };
            0
        }
        0x000F => {
            let mut p: Paint = std::mem::zeroed();
            let dc = BeginPaint(h, &mut p);
            APP.with(|cell| {
                if let Some(a) = cell.borrow_mut().as_mut() {
                    if a.ensure_backbuffer(dc) {
                        let mem = a.backbuffer_dc;
                        let oldfont = SelectObject(mem, a.font);
                        SetBkMode(mem, 1);
                        a.draw(mem);
                        BitBlt(dc, 0, 0, a.width, a.height, mem, 0, 0, 0x00CC0020);
                        SelectObject(mem, oldfont);
                    }
                }
            });
            EndPaint(h, &p);
            0
        }
        0x0014 => 1,
        0x0005 => {
            let p = coords(l);
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    a.resize(p.x, p.y);
                }
            });
            InvalidateRect(h, null(), 0);
            0
        }
        0x0113 => {
            let changed = APP.with(|c| c.borrow_mut().as_mut().map(|a| a.tick()).unwrap_or(false));
            if changed {
                InvalidateRect(h, null(), 0);
            }
            0
        }
        0x0201 => {
            let p = coords(l);
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    if a.menu {
                        return;
                    }
                    a.drag = Some((p, a.target_center));
                }
            });
            SetCapture(h);
            0
        }
        0x0200 => {
            let p = coords(l);
            let changed = APP.with(|c| {
                let mut v = c.borrow_mut();
                if let Some(a) = v.as_mut() {
                    if let Some((start, center)) = a.drag {
                        a.target_center.x = center.x - (p.x - start.x) as f32 / a.target_scale;
                        a.target_center.y = center.y - (p.y - start.y) as f32 / a.target_scale;
                        a.clamp_target();
                        a.map_dirty = true;
                        return true;
                    }
                    let panel_hover = a.show_overview && a.panel_layout().contains(p);
                    let next = if panel_hover
                        || p.y < 40
                        || p.y > a.height - 29
                        || (!a.show_overview && a.selected.is_some() && p.x >= a.width - 278)
                    {
                        None
                    } else {
                        let w = a.world(p);
                        a.owner_at(&a.territory, w)
                    };
                    if next != a.hover {
                        a.hover = next;
                        return true;
                    }
                }
                false
            });
            if changed {
                InvalidateRect(h, null(), 0);
            }
            0
        }
        0x0202 => {
            let p = coords(l);
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    let mut clicked = false;
                    if a.menu {
                        a.click(p);
                        clicked = true;
                    } else if let Some((start, _)) = a.drag.take() {
                        if (p.x - start.x).abs() + (p.y - start.y).abs() < 5 {
                            a.click(p);
                            clicked = true;
                        }
                    }
                    if clicked {
                        a.invalidate_map();
                    }
                }
            });
            ReleaseCapture();
            InvalidateRect(h, null(), 0);
            0
        }
        0x0215 => {
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    a.drag = None;
                }
            });
            0
        }
        0x0204 => {
            let p = coords(l);
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    a.invalidate_map();
                    if let Some(d) = a.transfer.as_mut() {
                        d.points.pop();
                        if d.points.is_empty() {
                            d.base = None;
                        }
                        return;
                    }
                    if let Some(player) = a.player {
                        let city = a
                            .cities
                            .iter()
                            .enumerate()
                            .filter(|(i, c)| {
                                (c.population >= 100000 || a.scale >= 35.)
                                    && a.city_owners.get(*i).copied().flatten() == Some(player)
                            })
                            .filter_map(|(i, c)| {
                                let q = a.screen(c.point);
                                let d = (q.x - p.x) as f64 * (q.x - p.x) as f64
                                    + (q.y - p.y) as f64 * (q.y - p.y) as f64;
                                (d <= 16. * 16.).then_some((i, d))
                            })
                            .min_by(|a, b| a.1.total_cmp(&b.1))
                            .map(|v| v.0);
                        if city.is_some() {
                            a.inspect_city = city;
                            a.selected = Some(player);
                            a.pending_build = None;
                            a.show_politics = false;
                            a.show_economy = false;
                            a.show_crises = false;
                            a.show_objectives = false;
                            a.city_build_mode = true;
                            a.status.clear();
                        }
                    }
                }
            });
            InvalidateRect(h, null(), 0);
            0
        }
        0x020A => {
            let mut p = coords(l);
            ScreenToClient(h, &mut p);
            let delta = ((w >> 16) as u16) as i16;
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    if a.show_overview && a.panel_layout().contains(p) {
                        if let Some(i) = a.selected {
                            let rows = a.panel_rows(i);
                            a.panel_scroll = (a.panel_scroll - delta.signum() as i32 * 75)
                                .clamp(0, a.panel_max_scroll(&rows));
                        }
                    } else {
                        a.zoom(p, delta);
                    }
                }
            });
            InvalidateRect(h, null(), 0);
            0
        }
        0x0100 => {
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    if w == 0x4C {
                        toggle_language();
                        a.invalidate_map();
                        return;
                    }
                    if a.menu {
                        match w {
                            0x0D => a.menu_action(0),
                            0x78 => a.menu_action(1),
                            0x77 => a.menu_action(2),
                            _ => (),
                        }
                        return;
                    }
                    if a.transfer.is_some() && w == 0x0D {
                        a.finish_transfer();
                        return;
                    }
                    if a.transfer.is_some() && w == 0x1B {
                        a.transfer = None;
                        a.status.clear();
                        return;
                    }
                    if !a.show_overview && a.player.is_none() && a.selected.is_some() {
                        if w == 0x0D {
                            if let Some(i) = a.selected {
                                a.select_player(i);
                            }
                            a.status.clear();
                            return;
                        }
                        if w == 0x1B {
                            a.selected = None;
                            a.status.clear();
                            a.invalidate_map();
                            return;
                        }
                    }
                    match w {
                        0x51 => {
                            if a.show_overview {
                                a.show_overview = false;
                            } else {
                                a.open_overview();
                            }
                        }
                        0x1B if a.show_overview => {
                            a.show_overview = false;
                            a.status.clear();
                        }
                        _ if a.show_overview => (),
                        0x20 => a.paused = !a.paused,
                        0x4E => a.toolbar_action(7),
                        0x42 => a.open_player_tab(3),
                        0x4A => a.toolbar_action(5),
                        0x4D => {
                            a.map_mode = (a.map_mode + 1) % 5;
                            a.invalidate_map();
                        }
                        0x70 => {
                            a.map_mode = 0;
                            a.invalidate_map();
                        }
                        0x71 => {
                            a.map_mode = 2;
                            a.invalidate_map();
                        }
                        0x72 => {
                            a.map_mode = 4;
                            a.invalidate_map();
                        }
                        0x73 => {
                            a.map_mode = 1;
                            a.invalidate_map();
                        }
                        0x75 => {
                            a.map_mode = 3;
                            a.invalidate_map();
                        }
                        0x50 => {
                            if a.player == a.selected && a.player.is_some() {
                                a.open_player_tab(1);
                            }
                        }
                        0x31..=0x35 => {
                            a.speed = w - 0x31;
                            a.fraction = 0.;
                        }
                        0x1B if a.show_objectives
                            || a.show_crises
                            || a.show_economy
                            || a.show_politics =>
                        {
                            a.show_objectives = false;
                            a.show_crises = false;
                            a.show_economy = false;
                            a.show_politics = false;
                            a.status.clear();
                        }
                        0x1B if a.inspect_city.is_some() => {
                            a.inspect_city = None;
                            a.status.clear();
                        }
                        0x1B if a.pending_build.is_some() => {
                            a.pending_build = None;
                            a.status.clear();
                        }
                        0x1B => {
                            if a.player.is_none() {
                                a.menu = true;
                                a.status.clear();
                            }
                            a.selected = None;
                            a.player = None;
                            a.show_politics = false;
                            a.status.clear();
                            a.invalidate_map();
                        }
                        0x74 => a.save(),
                        0x78 => a.load(),
                        0x77 => a.load_from(a.autosave_path()),
                        0x52 => {
                            a.target_center = MapPoint { x: 180., y: 90. };
                            a.target_scale = (a.width as f32 / 360.).min(a.height as f32 / 180.);
                            a.clamp_target();
                            a.map_dirty = true;
                        }
                        0x25 | 0x41 => {
                            a.target_center.x -= 40. / a.target_scale;
                            a.clamp_target();
                            a.map_dirty = true;
                        }
                        0x27 | 0x44 => {
                            a.target_center.x += 40. / a.target_scale;
                            a.clamp_target();
                            a.map_dirty = true;
                        }
                        0x26 | 0x57 => {
                            a.target_center.y -= 40. / a.target_scale;
                            a.clamp_target();
                            a.map_dirty = true;
                        }
                        0x28 | 0x53 => {
                            a.target_center.y += 40. / a.target_scale;
                            a.clamp_target();
                            a.map_dirty = true;
                        }
                        _ => (),
                    }
                }
            });
            InvalidateRect(h, null(), 0);
            0
        }
        0x0010 => {
            APP.with(|c| {
                if let Some(a) = c.borrow_mut().as_mut() {
                    if a.player.is_some() {
                        a.autosave();
                    }
                }
            });
            DefWindowProcW(h, m, w, l)
        }
        0x0002 => {
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(h, m, w, l),
    }
}

#[repr(C)]
struct BitmapInfo {
    size: u32,
    width: i32,
    height: i32,
    planes: u16,
    bit_count: u16,
    compression: u32,
    size_image: u32,
    xppm: i32,
    yppm: i32,
    colors_used: u32,
    colors_important: u32,
}
unsafe fn preview(h: Hwnd, path: &Path) -> std::io::Result<()> {
    let dc = GetDC(h);
    let result = APP.with(|cell| {
        let mut app = cell.borrow_mut();
        let a = app.as_mut().unwrap();
        a.center = a.target_center;
        a.scale = a.target_scale;
        a.clamp();
        a.invalidate_map();
        let mem = CreateCompatibleDC(dc);
        let bmp = CreateCompatibleBitmap(dc, a.width, a.height);
        let old = SelectObject(mem, bmp);
        let font = SelectObject(mem, a.font);
        SetBkMode(mem, 1);
        a.draw(mem);
        SelectObject(mem, font);
        SelectObject(mem, old);
        let size = (a.width as usize) * (a.height as usize) * 4;
        let mut pixels = vec![0u8; size];
        let mut info = BitmapInfo {
            size: 40,
            width: a.width,
            height: -a.height,
            planes: 1,
            bit_count: 32,
            compression: 0,
            size_image: size as u32,
            xppm: 0,
            yppm: 0,
            colors_used: 0,
            colors_important: 0,
        };
        let lines = GetDIBits(
            dc,
            bmp,
            0,
            a.height as u32,
            pixels.as_mut_ptr().cast(),
            (&mut info as *mut BitmapInfo).cast(),
            0,
        );
        DeleteObject(bmp);
        DeleteDC(mem);
        if lines == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let mut bytes = Vec::with_capacity(size + 54);
        bytes.extend_from_slice(b"BM");
        bytes.extend_from_slice(&((size + 54) as u32).to_le_bytes());
        bytes.extend_from_slice(&[0; 4]);
        bytes.extend_from_slice(&54u32.to_le_bytes());
        bytes.extend_from_slice(&40u32.to_le_bytes());
        bytes.extend_from_slice(&a.width.to_le_bytes());
        bytes.extend_from_slice(&(-a.height).to_le_bytes());
        bytes.extend_from_slice(&1u16.to_le_bytes());
        bytes.extend_from_slice(&32u16.to_le_bytes());
        bytes.extend_from_slice(&[0; 4]);
        bytes.extend_from_slice(&(size as u32).to_le_bytes());
        bytes.extend_from_slice(&[0; 16]);
        bytes.extend_from_slice(&pixels);
        std::fs::write(path, bytes)
    });
    ReleaseDC(h, dc);
    result
}

pub fn run() {
    unsafe {
        let mut token = 0;
        let input = GdiInput {
            version: 1,
            callback: null_mut(),
            no_thread: 0,
            no_codecs: 0,
        };
        if GdiplusStartup(&mut token, &input, null_mut()) != 0 {
            eprintln!("GDI+ startup failed");
            return;
        }
        let instance = GetModuleHandleW(null());
        let cls = wide("SovereignNativeWindow");
        let wc = WndClass {
            style: 3,
            proc: Some(window_proc),
            cls_extra: 0,
            wnd_extra: 0,
            instance,
            icon: null_mut(),
            cursor: LoadCursorW(null_mut(), 32512usize as *const u16),
            background: null_mut(),
            menu: null(),
            name: cls.as_ptr(),
        };
        if RegisterClassW(&wc) == 0 {
            eprintln!("Window registration failed");
            GdiplusShutdown(token);
            return;
        }
        let title = wide("Sovereign — Native Rust");
        let h = CreateWindowExW(
            0,
            cls.as_ptr(),
            title.as_ptr(),
            0x00CF0000,
            i32::MIN,
            i32::MIN,
            1200,
            760,
            null_mut(),
            null_mut(),
            instance,
            null_mut(),
        );
        if h.is_null() {
            eprintln!("Window creation failed");
            GdiplusShutdown(token);
            return;
        }
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let exe = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(Path::to_path_buf))
            .unwrap_or_else(|| root.clone());
        let base_path = if exe.join("assets/base.jpg").exists() {
            exe.join("assets/base.jpg")
        } else {
            root.join("assets/base.jpg")
        };
        let tile_root = std::env::var_os("SOVEREIGN_TILES")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                if exe.join("tiles").is_dir() {
                    exe.join("tiles")
                } else {
                    root.parent().unwrap().join("tiles")
                }
            });
        ENGLISH.with(|v| {
            v.set(
                std::fs::read_to_string("sovereign-language.txt")
                    .map(|s| s.trim() == "en")
                    .unwrap_or(false),
            )
        });
        let (countries, cities) = world::load_world();
        let borders = Borders::new(&countries);
        let country_index = CountryIndex::new(&countries);
        let investment_sites = InvestmentSites::new_indexed(&countries, &cities, &country_index);
        let (city_owners, city_populations) =
            investment_sites.ownership_and_populations(&cities, &Territory::default());
        let civic_defaults: Vec<Civic> = city_populations.iter().copied().map(Civic::new).collect();
        let mut city_draw_order: Vec<_> = (0..cities.len()).collect();
        city_draw_order.sort_by_key(|&index| std::cmp::Reverse(cities[index].population));
        let mut country_label_order: Vec<_> = (0..countries.len()).collect();
        country_label_order.sort_by(|&a, &b| {
            let area = |country: &Country| {
                (country.bounds[2] - country.bounds[0]) * (country.bounds[3] - country.bounds[1])
            };
            area(&countries[b]).total_cmp(&area(&countries[a]))
        });
        let states = countries.iter().map(|c| State::new(&c.id)).collect();
        let politics = countries.iter().map(|c| Politics::new(&c.id, 0)).collect();
        let font = CreateFontW(
            -18,
            0,
            0,
            0,
            400,
            0,
            0,
            0,
            1,
            0,
            0,
            5,
            0,
            wide("Segoe UI").as_ptr(),
        );
        let mut rect = Rect::default();
        GetClientRect(h, &mut rect);
        let mut a = App {
            menu: true,
            countries,
            country_index,
            cities,
            states,
            selected: None,
            player: None,
            diplomacy: Diplomacy::default(),
            borders,
            politics,
            placements: Placements::default(),
            territory: Territory::default(),
            crises: CrisisManager::default(),
            objectives: None,
            archived_objectives: Vec::new(),
            civic: civic_defaults.clone(),
            civic_defaults,
            investment_sites,
            city_populations,
            city_owners,
            city_draw_order,
            country_label_order,
            map_dirty: true,
            map_content_dirty: true,
            map_render_center: MapPoint { x: 195., y: 40. },
            map_render_scale: 14.,
            show_overview: false,
            overview_tab: 0,
            overview_party: 0,
            panel_expanded: false,
            panel_width: 340.,
            panel_scroll: 0,
            leader_image: null_mut(),
            leader_image_id: None,
            flag_image: null_mut(),
            flag_image_id: None,
            hud_flag_image: null_mut(),
            hud_flag_image_id: None,
            flag_root: if exe.join("assets/flags").is_dir() {
                exe.join("assets/flags")
            } else {
                root.join("assets/flags")
            },
            leader_root: if exe.join("assets/leaders").is_dir() {
                exe.join("assets/leaders")
            } else {
                root.join("assets/leaders")
            },
            show_objectives: false,
            show_crises: false,
            active_crisis: None,
            transfer: None,
            pending_build: None,
            inspect_city: None,
            city_build_mode: true,
            show_politics: false,
            show_economy: false,
            show_manpower: false,
            map_mode: 0,
            hover: None,
            width: rect.right.max(1),
            height: rect.bottom.max(1),
            center: MapPoint { x: 195., y: 40. },
            target_center: MapPoint { x: 195., y: 40. },
            scale: 14.,
            target_scale: 14.,
            drag: None,
            hours: 0,
            speed: 0,
            paused: false,
            fraction: 0.,
            last: Instant::now(),
            last_objective_update: Instant::now(),
            backbuffer_dc: null_mut(),
            backbuffer_bitmap: null_mut(),
            backbuffer_old: null_mut(),
            backbuffer_width: 0,
            backbuffer_height: 0,
            map_dc: null_mut(),
            map_bitmap: null_mut(),
            map_old: null_mut(),
            map_width: 0,
            map_height: 0,
            font,
            base: image(&base_path),
            tiles: HashMap::new(),
            tile_usage: HashMap::new(),
            tile_clock: 0,
            tile_root,
            last_autosave: Instant::now(),
            save_path: std::env::current_dir()
                .unwrap_or_else(|_| exe.clone())
                .join("sovereign-native.sav"),
            status: String::new(),
            feed: VecDeque::new(),
        };
        a.clamp();
        if let Ok(mode) = std::env::var("SOVEREIGN_PREVIEW_MODE") {
            if let Ok(n) = mode.parse::<u8>() {
                a.map_mode = n.min(4);
            }
        }
        if let Ok(id) = std::env::var("SOVEREIGN_PREVIEW_COUNTRY") {
            if let Some(i) = a.countries.iter().position(|c| c.id == id) {
                a.select_player(i);
                a.menu = false;
            }
        }
        if let Ok(id) = std::env::var("SOVEREIGN_PREVIEW_FOREIGN") {
            if let Some(i) = a.countries.iter().position(|c| c.id == id) {
                a.selected = Some(i);
                if std::env::var_os("SOVEREIGN_PREVIEW_TRANSFER").is_some() {
                    if let Some(player) = a.player {
                        a.start_transfer(player, i);
                    }
                }
            }
        }
        if std::env::var_os("SOVEREIGN_PREVIEW_OVERVIEW").is_some() {
            a.open_overview();
            a.panel_width = 340.;
            if std::env::var_os("SOVEREIGN_PREVIEW_EXPANDED").is_some() {
                a.panel_expanded = true;
                a.panel_width = 490.;
            }
        }
        if let Ok(tab) = std::env::var("SOVEREIGN_PREVIEW_TAB") {
            if let Ok(tab) = tab.parse::<usize>() {
                a.overview_tab = tab.min(3);
            }
        }
        if std::env::var_os("SOVEREIGN_PREVIEW_OBJECTIVES").is_some() && a.player.is_some() {
            a.toolbar_action(5);
        }
        if std::env::var_os("SOVEREIGN_PREVIEW_ECONOMY").is_some() && a.player.is_some() {
            a.show_economy = true;
        }
        APP.with(|c| *c.borrow_mut() = Some(a));
        if let Some(path) = std::env::var_os("SOVEREIGN_PREVIEW") {
            if let Err(e) = preview(h, Path::new(&path)) {
                eprintln!("Preview failed: {e}");
            }
            DestroyWindow(h);
        } else {
            ShowWindow(h, 5);
            SetTimer(h, 1, 16, null_mut());
            InvalidateRect(h, null(), 0);
            let mut msg: Msg = std::mem::zeroed();
            while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        APP.with(|c| {
            if let Some(mut a) = c.borrow_mut().take() {
                a.release_backbuffer();
                a.release_mapbuffer();
                if !a.base.is_null() {
                    GdipDisposeImage(a.base);
                }
                if !a.flag_image.is_null() {
                    GdipDisposeImage(a.flag_image);
                }
                if !a.hud_flag_image.is_null() {
                    GdipDisposeImage(a.hud_flag_image);
                }
                if !a.leader_image.is_null() {
                    GdipDisposeImage(a.leader_image);
                }
                for (_, img) in a.tiles {
                    if !img.is_null() {
                        GdipDisposeImage(img);
                    }
                }
                DeleteObject(a.font);
            }
        });
        GdiplusShutdown(token);
    }
}
