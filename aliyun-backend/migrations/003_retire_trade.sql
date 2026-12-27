-- The retired simulator created these tables itself, outside the main schema.
-- The caller runs all four drops in one transaction with secure_delete enabled.
DROP TABLE IF EXISTS trade_journal_days;
DROP TABLE IF EXISTS trade_sim_accounts;
DROP TABLE IF EXISTS trade_market_briefs;
DROP TABLE IF EXISTS trade_report_news;
