package xyz.wanderingfiction.app;

import static xyz.wanderingfiction.app.NovelAdminScreen.*;
import static xyz.wanderingfiction.app.ScreenTools.*;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.text.InputType;
import android.util.LruCache;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

final class AdminEditorial extends AdminPage {
    // The same fixed public gallery as site-photos.js. No URL is supplied by a story or operator.
    private static final String[] PHOTOS = {"angler", "bench", "cape", "gate", "window", "cat"};
    private static final String[] PRINTS = {"独钓", "长椅", "海岬", "门前", "窗前", "回头"};
    private static final String[] SLOTS = {"opening", "turn", "waiting"};
    private static final String[] COLUMNS = {"每周一个开头", "本周最意外的一笔", "等待很久的故事"};
    private static final Executor DECODE = Executors.newSingleThreadExecutor();
    private static final LruCache<String, Bitmap> COVERS = new LruCache<>(6);
    private final String path;
    private String photo;

    AdminEditorial(NovelAdminScreen center, Route route, LinearLayout body) {
        super(center, route, body);
        path = "/admin/featured/" + encode(route.id);
    }

    static String photoName(String value) {
        int index = Arrays.asList(PHOTOS).indexOf(value);
        return index < 0 ? value : PRINTS[index];
    }

    @Override void load() {
        if (route.section == Section.FEATURE) {
            fetch("/public/stories/" + encode(route.id), this::edit);
            return;
        }
        if (route.filter.isEmpty()) route.filter = "0";
        LinearLayout tools = card();
        search(tools, "搜索书名或公开署名");
        filters(tools, new String[]{"0", "1"}, new String[]{"全部公开", "已入选"});
        fetch("/public/stories?featured=" + route.filter + "&columns=1&page=" + (route.page + 1)
            + "&q=" + encode(route.query), data -> {
            JSONObject columns = data.optJSONObject("columns");
            if (columns != null) {
                LinearLayout box = card();
                title(box, "本周栏目");
                for (int i = 0; i < SLOTS.length; i++) {
                    JSONObject selected = columns.optJSONObject(SLOTS[i]);
                    note(box, COLUMNS[i]);
                    line(box, selected != null ? selection(selected)
                        : i == 1 ? "待选稿" : "暂无符合条件的作品", 15, Ui.TEXT);
                }
            }
            JSONArray stories = array(data, "stories");
            if (empty(stories.length(), "1".equals(route.filter) ? "暂无精选，可从全部公开中选稿" : "暂无匹配作品")) return;
            for (int i = 0; i < stories.length(); i++) {
                JSONObject item = stories.optJSONObject(i);
                LinearLayout box = card();
                String title = string(item, "title");
                String key = string(item, "photo");
                title(box, title);
                String tags = (item.optBoolean("featured") ? "已入选  " : "")
                    + (item.optBoolean("openingOnly") ? "仅开篇  " : "")
                    + (item.optInt("issue") > 0 ? "第 " + item.optInt("issue") + " 期  " : "")
                    + (item.optBoolean("spotlight") ? "活动置顶" : "");
                if (!tags.isEmpty()) line(box, tags, 13, Ui.GOLD);
                note(box, joinNames(array(item, "bylines")) + "  ·  " + item.optInt("lineCount") + " 笔");
                if (Arrays.asList(PHOTOS).contains(key)) cover(box, key, 112);
                excerpt(box, string(item, "excerpt"));
                actions(box, button("精选设置", () -> center.open(new Route(Section.FEATURE, string(item, "id"), title))));
            }
            pager(data.optBoolean("hasMore"));
        });
    }

    private static String selection(JSONObject item) {
        return "《" + string(item, "title") + "》第 " + item.optInt("seq") + " 笔";
    }

    private void cover(LinearLayout box, String key, int height) {
        ImageView image = new ImageView(a);
        image.setScaleType(ImageView.ScaleType.CENTER_CROP);
        image.setContentDescription(photoName(key));
        image.setBackgroundColor(Ui.SURFACE_2);
        box.addView(Ui.space(a, 7));
        box.addView(image, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(height)));
        Bitmap cached = COVERS.get(key);
        if (cached != null) {
            image.setImageBitmap(cached);
            return;
        }
        a.api().download("https://wanderingfiction.xyz/photos/" + key + ".webp?v=1", new ApiClient.BinaryCallback() {
            @Override public void onSuccess(byte[] data, String type, String name) {
                if (!current()) return;
                DECODE.execute(() -> {
                    BitmapFactory.Options options = new BitmapFactory.Options();
                    options.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(data, 0, data.length, options);
                    options.inJustDecodeBounds = false;
                    options.inSampleSize = 1;
                    while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 800) options.inSampleSize *= 2;
                    Bitmap picture = BitmapFactory.decodeByteArray(data, 0, data.length, options);
                    if (picture != null) COVERS.put(key, picture);
                    a.runOnUiThread(() -> {
                        if (!current()) return;
                        if (picture == null) image.setVisibility(View.GONE);
                        else image.setImageBitmap(picture);
                    });
                });
            }

            @Override public void onError(String message, int status) {
                if (current()) image.setVisibility(View.GONE);
            }
        });
    }

    private void edit(JSONObject story) {
        String title = "《" + string(story, "title") + "》";
        boolean featured = story.optBoolean("featured");
        LinearLayout header = card();
        title(header, title);
        JSONArray passages = array(story, "lines");
        expandable(header, "read", "公开原文 · " + passages.length() + " 笔", reader -> {
            for (int i = 0; i < passages.length(); i++) {
                JSONObject passage = passages.optJSONObject(i);
                note(reader, "第 " + passage.optInt("seq") + " 笔 · " + string(passage, "byline")
                    + (passage.optBoolean("ai") ? " · AI 辅助" : ""));
                excerpt(reader, string(passage, "content"));
            }
        });
        LinearLayout gallery = card();
        title(gallery, "首页配图");
        String initial = string(story, "photo");
        photo = Arrays.asList(PHOTOS).contains(initial) ? initial : "";
        TextView status = note(gallery, photo.isEmpty() ? "尚未指定配图" : "当前配图 · " + photoName(photo));
        LinearLayout[] cells = new LinearLayout[PHOTOS.length];
        for (int i = 0; i < cells.length; i++) {
            String key = PHOTOS[i];
            LinearLayout cell = Ui.column(a);
            cell.setPadding(dp(4), 0, dp(4), dp(4));
            cells[i] = cell;
            cover(cell, key, 88);
            TextView name = line(cell, PRINTS[i], 14, Ui.TEXT);
            name.setGravity(Gravity.CENTER);
            cell.setFocusable(true);
            cell.setContentDescription("选用配图 " + PRINTS[i]);
            cell.setOnClickListener(v -> {
                photo = key;
                highlight(cells);
                status.setText(a.getString(photo.equals(initial) ? R.string.admin_cover_current
                    : R.string.admin_cover_pending, photoName(key)));
            });
        }
        highlight(cells);
        int n = a.getResources().getConfiguration().screenWidthDp >= 540 ? 3 : 2;
        for (int i = 0; i < cells.length; i += n) split(gallery, Arrays.copyOfRange(cells, i, i + n));
        String label = featured ? "保存配图" : "选入首页精选";
        Button save = primary(label, () -> {
            if (featured && photo.isEmpty()) {
                Ui.toast(a, "请先选择一张配图");
                return;
            }
            String detail = featured ? "更新首页配图。" : story.optBoolean("openingOnly")
                ? "仅展示已获授权的开篇。" : "将在首页精选中展示。";
            post(label, title + detail + (photo.isEmpty() ? "" : "\n配图  " + photoName(photo)), path,
                json("featured", true, "photo", photo.isEmpty() ? null : photo));
        });
        if (!featured) {
            actions(gallery, save);
            note(gallery, "入选后可设置期号及每周栏目。");
            return;
        }
        actions(gallery, save, danger("撤下精选", () -> confirm("撤下精选", title
            + " 将同时移出每周选稿和首页置顶活动，公开阅读不受影响。", "POST", path,
            json("featured", false), center::handleBack)));
        LinearLayout issue = card();
        title(issue, "小红书期号");
        note(issue, "每期只选一部作品。在作品管理中同时置顶，才能参加首页置顶活动。");
        EditText number = field(issue, "1 至 9999，留空移除", 5, false);
        number.setInputType(InputType.TYPE_CLASS_NUMBER);
        if (story.optInt("issue") > 0) number.setText(string(story, "issue"));
        actions(issue, button("保存期号", () -> {
            String raw = value(number);
            if (!raw.isEmpty() && !raw.matches("[1-9][0-9]{0,3}")) {
                number.setError("请填写 1 至 9999 的期号，或留空移除");
                return;
            }
            post(raw.isEmpty() ? "移除期号" : "保存期号", title + (raw.isEmpty() ? "将移除期号。" : "将设为第 " + raw + " 期。"),
                path + "/issue", json("issue", raw.isEmpty() ? JSONObject.NULL : Integer.parseInt(raw)));
        }));
        fetch(path + "/columns", this::picks);
    }

    private void highlight(LinearLayout[] cells) {
        for (int i = 0; i < cells.length; i++) {
            boolean active = PHOTOS[i].equals(photo);
            cells[i].setSelected(active);
            cells[i].setBackground(Ui.background(active ? Ui.PRIMARY_SOFT : Ui.SURFACE_2,
                active ? Ui.PRIMARY_INK : Ui.BORDER, 5, a));
        }
    }

    private void picks(JSONObject data) {
        String week = string(data, "week");
        JSONObject current = data.optJSONObject("current");
        JSONArray options = array(data, "options");
        body.addView(Ui.sectionTitle(a, "本周栏目选稿"));
        note(body, "本周从 " + week + " 开始，每周一北京时间零点换期。");
        for (int i = 0; i < 2; i++) {
            String slot = SLOTS[i];
            String title = COLUMNS[i];
            boolean opening = i == 0;
            JSONObject picked = current == null ? null : current.optJSONObject(slot);
            LinearLayout box = card();
            title(box, title);
            String previous = picked != null ? "已选" + selection(picked)
                : opening ? "默认从精选连载中轮换。" : "选入续写后会同时展示上一笔的结尾。";
            note(box, previous);
            ArrayList<JSONObject> choices = new ArrayList<>();
            ArrayList<String> labels = new ArrayList<>();
            int existing = -1;
            for (int j = 0; j < options.length(); j++) {
                JSONObject item = options.optJSONObject(j);
                int seq = item.optInt("seq");
                if ((seq == 1) != opening) continue;
                if (picked != null && picked.optBoolean("here") && seq == picked.optInt("seq")) existing = choices.size();
                choices.add(item);
                labels.add("第 " + seq + " 笔  " + string(item, "excerpt"));
            }
            if (choices.isEmpty()) {
                note(box, opening ? "只有连载中的开篇可选。" : "暂时没有可选的续写。");
                continue;
            }
            Spinner picker = Ui.darkSpinner(a, labels);
            picker.setContentDescription(title);
            picker.setSelection(Math.max(0, existing));
            box.addView(picker);
            String label = picked == null ? "选入本周" : "替换选稿";
            Button choose = primary(label, () -> {
                int position = picker.getSelectedItemPosition();
                if (position < 0 || position >= choices.size()) return;
                choose(week, slot, choices.get(position), false, label, title + "\n" + previous);
            });
            if (existing < 0) actions(box, choose);
            else {
                JSONObject item = choices.get(existing);
                String clear = opening ? "恢复轮换" : "撤下这一笔";
                actions(box, choose, danger(clear, () -> choose(week, slot, item, true, clear, title)));
            }
        }
        note(body, "「等待很久的故事」自动推荐至少七天无人接笔、全文公开且可续写的精选作品。");
    }

    private void choose(String week, String slot, JSONObject item, boolean remove, String label, String details) {
        post(label, details + "\n\n《" + route.title + "》第 " + item.optInt("seq") + " 笔\n" + string(item, "excerpt"),
            path + "/columns", json("week", week, "slot", slot, "seq", item.optInt("seq"),
                "version", item.opt("version"), "remove", remove));
    }
}
