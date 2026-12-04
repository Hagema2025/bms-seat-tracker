"""Run the seat tracker with: python -m seat_tracker"""
import sys
from .config import TG_BOT_TOKEN, TG_GROUP_CHAT_ID
from .runner import main


def run():
    if not TG_BOT_TOKEN or not TG_GROUP_CHAT_ID:
        print("❌ CRITICAL ERROR: Telegram bot token or chat ID is missing. Execution halted.")
        return 1
    main()
    return 0


if __name__ == "__main__":
    sys.exit(run())
