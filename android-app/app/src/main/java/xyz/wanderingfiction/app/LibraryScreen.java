package xyz.wanderingfiction.app;

import android.app.AlertDialog;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

public final class LibraryScreen implements AppScreen {
    private static final int MAX_FILE_BYTES = 35 * 1024 * 1024;

    private final MainActivity activity;
    private FrameLayout host;
    private String query = "";
    private String sort = "az";

    public LibraryScreen(MainActivity activity) {
        this.activity = activity;
    }

    @Override
    public String title() {
        return "图书馆";
    }

    @Override
    public String navSection() {
        return AppScreen.NAV_FEATURES;
    }

    @Override
    public String assistantPath() {
        return "/library.html";
    }

    @Override
    public View createView() {
        host = new FrameLayout(activity);
        host.addView(Ui.loading(activity));
        load();
        return host;
    }

    private void load() {
        String path = "/library/books?q=" + ScreenTools.encode(query) + "&sort=" + sort;
        activity.api().get(path, new ApiClient.JsonCallback() {
            @Override
            public void onSuccess(JSONObject data) {
                render(ScreenTools.array(data, "books"));
            }

            @Override
            public void onError(String message, int status) {
                host.removeAllViews();
                host.addView(Ui.empty(activity, "图书馆读取失败", message));
            }
        });
    }

    private void render(JSONArray books) {
        host.removeAllViews();
        LinearLayout page = Ui.page(activity, 16, 28);

        LinearLayout header = Ui.row(activity);
        LinearLayout intro = Ui.column(activity);
        intro.addView(Ui.heading(activity, "个人图书馆", 23));
        TextView detail = Ui.text(activity, "搜索书名或作者，登录后可下载到手机。", 13, Ui.MUTED);
        detail.setPadding(0, Ui.dp(activity, 5), 0, 0);
        intro.addView(detail);
        header.addView(intro, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        if (activity.isAdmin()) {
            Button upload = Ui.button(activity, "上传", true);
            upload.setOnClickListener(view -> showUploadDialog());
            header.addView(upload);
        }
        page.addView(header);

        LinearLayout searchRow = Ui.row(activity);
        searchRow.setPadding(0, Ui.dp(activity, 16), 0, 0);
        EditText search = Ui.input(activity, "搜索书名或作者", false);
        search.setText(query);
        searchRow.addView(search, new LinearLayout.LayoutParams(0, Ui.dp(activity, 48), 1));
        Button submit = Ui.button(activity, "搜索", false);
        LinearLayout.LayoutParams searchButtonParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 48)
        );
        searchButtonParams.leftMargin = Ui.dp(activity, 8);
        searchRow.addView(submit, searchButtonParams);
        page.addView(searchRow);
        submit.setOnClickListener(view -> {
            query = search.getText().toString().trim();
            showLoadingAndLoad();
        });
        search.setOnEditorActionListener((view, actionId, event) -> {
            query = search.getText().toString().trim();
            showLoadingAndLoad();
            return true;
        });

        LinearLayout sortRow = Ui.row(activity);
        sortRow.setPadding(0, Ui.dp(activity, 10), 0, Ui.dp(activity, 4));
        Button az = Ui.button(activity, "A → Z", "az".equals(sort));
        Button za = Ui.button(activity, "Z → A", "za".equals(sort));
        sortRow.addView(az);
        LinearLayout.LayoutParams sortParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, Ui.dp(activity, 40)
        );
        sortParams.leftMargin = Ui.dp(activity, 7);
        sortRow.addView(za, sortParams);
        az.setOnClickListener(view -> {
            sort = "az";
            showLoadingAndLoad();
        });
        za.setOnClickListener(view -> {
            sort = "za";
            showLoadingAndLoad();
        });
        page.addView(sortRow);

        if (books.length() == 0) {
            page.addView(Ui.empty(
                activity,
                query.isEmpty() ? "图书馆还是空的" : "没有匹配的图书",
                query.isEmpty() ? "管理员上传图书后会显示在这里" : "换个关键词再试"
            ));
        }
        for (int i = 0; i < books.length(); i++) {
            JSONObject book = books.optJSONObject(i);
            if (book == null) continue;
            page.addView(Ui.space(activity, 10));
            page.addView(bookRow(book));
        }
        host.addView(Ui.scroll(activity, page));
    }

    private View bookRow(JSONObject book) {
        LinearLayout panel = Ui.panel(activity);
        LinearLayout row = Ui.row(activity);
        TextView extension = Ui.badge(
            activity,
            book.optString("fileExt", "FILE").toUpperCase(Locale.ROOT),
            Ui.BLUE,
            Ui.SOFT_BLUE
        );
        row.addView(extension);
        LinearLayout text = Ui.column(activity);
        text.setPadding(Ui.dp(activity, 12), 0, Ui.dp(activity, 10), 0);
        TextView title = Ui.heading(activity, book.optString("title"), 16);
        title.setMaxLines(2);
        text.addView(title);
        TextView meta = Ui.text(
            activity,
            book.optString("author") + " · " + sizeLabel(book.optLong("sizeBytes")),
            12,
            Ui.MUTED
        );
        meta.setPadding(0, Ui.dp(activity, 5), 0, 0);
        text.addView(meta);
        row.addView(text, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        Button download = Ui.button(activity, "下载", true);
        download.setOnClickListener(view -> activity.requireLogin(() -> downloadBook(book)));
        row.addView(download);
        panel.addView(row);
        return panel;
    }

    private void downloadBook(JSONObject book) {
        String extension = book.optString("fileExt", "").trim();
        String fallbackName = book.optString("title", "book")
            + (extension.isEmpty() ? "" : "." + extension);
        String fileName = book.optString("fileName", fallbackName);
        activity.enqueueAuthenticatedDownload(
            "/library/books/" + book.optString("id") + "/download",
            fileName,
            book.optString("mimeType", "application/octet-stream")
        );
    }

    private void showUploadDialog() {
        LinearLayout form = Ui.column(activity);
        form.setPadding(Ui.dp(activity, 20), 0, Ui.dp(activity, 20), 0);
        EditText title = Ui.input(activity, "书名", false);
        EditText author = Ui.input(activity, "作者", false);
        Button choose = Ui.button(activity, "选择文件", false);
        TextView selected = Ui.text(activity, "尚未选择文件", 12, Ui.MUTED);
        selected.setPadding(0, Ui.dp(activity, 8), 0, 0);
        form.addView(Ui.label(activity, "书名"));
        form.addView(title);
        form.addView(Ui.label(activity, "作者"));
        form.addView(author);
        form.addView(Ui.label(activity, "电子书文件"));
        form.addView(choose, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, Ui.dp(activity, 44)
        ));
        form.addView(selected);

        final byte[][] fileBytes = {null};
        final String[] fileName = {""};
        final String[] mimeType = {"application/octet-stream"};
        choose.setOnClickListener(view -> activity.openDocument("*/*", (uri, name, mime, bytes) -> {
            if (bytes.length > MAX_FILE_BYTES) {
                Ui.toast(activity, "单个文件不能超过 35MB");
                return;
            }
            fileBytes[0] = bytes;
            fileName[0] = name;
            mimeType[0] = mime.isEmpty() ? "application/octet-stream" : mime;
            selected.setText(String.format(Locale.CHINA, "%s · %s", name, sizeLabel(bytes.length)));
            selected.setTextColor(Ui.TEXT);
        }));

        AlertDialog dialog = new AlertDialog.Builder(activity)
            .setTitle("上传图书")
            .setView(form)
            .setNegativeButton("取消", null)
            .setPositiveButton("上传", null)
            .create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String bookTitle = title.getText().toString().trim();
            String bookAuthor = author.getText().toString().trim();
            if (bookTitle.isEmpty() || bookAuthor.isEmpty() || fileBytes[0] == null) {
                Ui.toast(activity, "请填写书名、作者并选择文件");
                return;
            }
            Button upload = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            Ui.setBusy(upload, true, "上传");
            JSONObject body = ScreenTools.json(
                "title", bookTitle,
                "author", bookAuthor,
                "fileName", fileName[0],
                "mimeType", mimeType[0],
                "base64Data", Base64.encodeToString(fileBytes[0], Base64.NO_WRAP)
            );
            activity.api().post("/library/books", body, new ApiClient.JsonCallback() {
                @Override
                public void onSuccess(JSONObject data) {
                    dialog.dismiss();
                    Ui.toast(activity, "图书已上传");
                    showLoadingAndLoad();
                }

                @Override
                public void onError(String message, int status) {
                    Ui.setBusy(upload, false, "上传");
                    Ui.toast(activity, message);
                }
            });
        }));
        dialog.show();
    }

    private void showLoadingAndLoad() {
        host.removeAllViews();
        host.addView(Ui.loading(activity));
        load();
    }

    private static String sizeLabel(long bytes) {
        if (bytes >= 1024L * 1024L) {
            return String.format(java.util.Locale.CHINA, "%.1f MB", bytes / (1024f * 1024f));
        }
        if (bytes >= 1024L) {
            return String.format(java.util.Locale.CHINA, "%.0f KB", bytes / 1024f);
        }
        return bytes + " B";
    }
}
