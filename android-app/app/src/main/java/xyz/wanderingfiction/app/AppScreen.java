package xyz.wanderingfiction.app;

import android.view.View;

public interface AppScreen {
    String NAV_HOME = "home";
    String NAV_FEATURES = "features";
    String NAV_NOVEL = "novel";
    String NAV_PRACTICE = "practice";
    String NAV_LIFE = "life";
    String NAV_PROFILE = "profile";

    String title();
    String assistantPath();
    View createView();

    default String navSection() {
        return "";
    }

    default void onVisible() {
    }

    default void onHidden() {
    }

    default void onForeground() {
    }

    default boolean handleBack() {
        return false;
    }
}
