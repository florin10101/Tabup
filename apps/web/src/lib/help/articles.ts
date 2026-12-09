/**
 * Help center content: the single source of truth for the /help pages AND the
 * assistant's knowledge of how the app works. When a feature changes, update
 * (or add) its article here and both surfaces stay in sync.
 *
 * Text fields support light inline markup: **bold**, `code`, and
 * [link text](/in-app/path) or [link text](https://external.example).
 */

export type HelpCategoryId =
  | "getting-started"
  | "adding-expenses"
  | "find-and-understand"
  | "organize"
  | "signals"
  | "assistant"
  | "account"
  | "troubleshooting"

export type HelpBlock =
  | { type: "p"; text: string }
  | { type: "steps"; items: { title: string; body?: string }[] }
  | { type: "tip" | "note"; text: string }
  | { type: "list"; items: string[] }

export type HelpSection = { id: string; heading: string; blocks: HelpBlock[] }

export type HelpArticle = {
  slug: string
  title: string
  /** One line, used on cards, in search and in the assistant's index. */
  summary: string
  category: HelpCategoryId
  /** Synonyms people actually type, for the page search. */
  keywords: string[]
  sections: HelpSection[]
  /** "Open in app" deep links. */
  appLinks: { label: string; href: string }[]
  related: string[]
  /** Suggestion chips shown in the assistant while this article is open. */
  askPrompts: string[]
  /** Kept in the source but left out of the help center, search and the assistant's index. */
  hidden?: boolean
}

export const HELP_CATEGORIES: { id: HelpCategoryId; title: string; description: string }[] = [
  { id: "getting-started", title: "Getting started", description: "Learn the basics and set up your first week." },
  { id: "adding-expenses", title: "Adding expenses", description: "Every way to get a receipt into Tab Up." },
  { id: "find-and-understand", title: "Find and understand", description: "Search, review and export your spending." },
  { id: "organize", title: "Organize", description: "Keep receipts sorted with tags and groups." },
  { id: "signals", title: "Signals", description: "Budget alerts, reminders and return windows." },
  { id: "assistant", title: "Assistant", description: "Ask questions and make changes by chat." },
  { id: "account", title: "Account", description: "Your profile, appearance, sign-in details, plan and billing, forwarding and data." },
  { id: "troubleshooting", title: "Troubleshooting", description: "Fix the most common snags." },
]

export const POPULAR_SLUGS = ["scan-or-upload-a-receipt", "budget-alerts-and-trackers", "forward-email-receipts"]

const ALL_HELP_ARTICLES: HelpArticle[] = [
  // ─── Getting started ──────────────────────────────────────────────────────
  {
    slug: "what-tab-up-does",
    title: "What Tab Up does",
    summary: "A quick tour of how receipts, signals and the assistant fit together.",
    category: "getting-started",
    keywords: ["overview", "intro", "about", "tour", "features", "start"],
    sections: [
      {
        id: "overview",
        heading: "The big picture",
        blocks: [
          {
            type: "p",
            text: "Tab Up turns receipts into a searchable record of your spending. You get receipts in, we read the details for you, and you can ask questions or set alerts without doing any math.",
          },
          {
            type: "list",
            items: [
              "**Capture:** scan a photo, upload a file, text it, or forward an email. Several photos of one purchase are combined into a single expense automatically. See [Scan or upload a receipt](/help/scan-or-upload-a-receipt).",
              "**Review:** every receipt keeps its vendor, date, total and line items. See [Receipt details and editing](/help/receipt-details-and-editing).",
              "**Watch:** Signals alert you when spending crosses a limit or a date is coming up. See [Budget alerts and trackers](/help/budget-alerts-and-trackers).",
              "**Ask:** the assistant answers questions about your spending and can make edits. See [What to ask the assistant](/help/what-to-ask-the-assistant).",
            ],
          },
        ],
      },
      {
        id: "home-screen",
        heading: "Your home screen",
        blocks: [
          {
            type: "p",
            text: "Home has two tabs. **Activity** lists your receipts, newest first. **Signals** lists your trackers and reminders. Use the search button to look through whichever tab you are on. On Activity you can also filter and sort the list. See [Filter and sort your activity](/help/filter-and-sort-your-activity).",
          },
          { type: "tip", text: "Open the assistant from the chat button at any time. It knows which screen you are on." },
        ],
      },
    ],
    appLinks: [{ label: "Open home", href: "/" }],
    related: ["first-week-checklist", "scan-or-upload-a-receipt"],
    askPrompts: ["What can Tab Up do?", "Where should I start?", "How do Signals work?"],
  },
  {
    slug: "first-week-checklist",
    title: "First-week checklist",
    summary: "Four quick steps that make Tab Up work well from day one.",
    category: "getting-started",
    keywords: ["setup", "onboarding", "begin", "new user", "checklist", "first"],
    sections: [
      {
        id: "checklist",
        heading: "Do these four things",
        blocks: [
          {
            type: "steps",
            items: [
              {
                title: "Add your first receipt",
                body: "Snap a photo or upload a file. Details like vendor, date and total are filled in for you. See [Scan or upload a receipt](/help/scan-or-upload-a-receipt).",
              },
              {
                title: "Set up forwarding",
                body: "Forward email receipts and text photos to your personal addresses. See [Forwarding addresses and phone number](/help/forwarding-addresses-and-phone-number).",
              },
              {
                title: "Create one budget alert",
                body: "Pick a category you want to watch, like dining out, and a monthly limit. See [Budget alerts and trackers](/help/budget-alerts-and-trackers).",
              },
              {
                title: "Ask the assistant a question",
                body: "Try \"How much did I spend on groceries last month?\" and see the total with the receipts behind it.",
              },
            ],
          },
          { type: "note", text: "You can do these in any order. Nothing is required except adding receipts." },
        ],
      },
    ],
    appLinks: [
      { label: "Add a receipt", href: "/" },
      { label: "Profile settings", href: "/settings/profile" },
      { label: "Forwarding settings", href: "/settings/forwarding" },
    ],
    related: ["what-tab-up-does", "what-to-ask-the-assistant"],
    askPrompts: ["Which step should I do first?", "Why add my name and phone?", "How do I forward emails?"],
  },

  {
    slug: "set-up-your-account",
    title: "Set up your account",
    summary: "What the first-run setup asks for and why, and how to change any of it later.",
    category: "getting-started",
    keywords: ["onboarding", "welcome", "sign up", "new account", "invite", "invited", "setup", "first run", "contacts", "plan"],
    sections: [
      {
        id: "steps",
        heading: "The setup steps",
        blocks: [
          {
            type: "p",
            text: "The first time you sign in, a short guided setup walks you through the basics. It takes about a minute, and everything you enter can be changed later in Settings.",
          },
          {
            type: "steps",
            items: [
              { title: "Welcome", body: "A quick look at capturing expenses, Signals and the assistant." },
              { title: "Your name", body: "Used to match receipts that are printed with your name." },
              { title: "Your email and phone number", body: "Confirm the email you sign in with, and add the phone number you will text receipts from. Messages from numbers that are not saved on your account are ignored." },
              { title: "A password (invited users only)", body: "If someone invited you, pick a password so you can sign in next time." },
              { title: "Save Tab Up to your contacts", body: "Saves the Tab Up number and your personal email address to your phone, so texting or forwarding a receipt is one tap." },
              { title: "Pick your plan", body: "Start on Free and upgrade whenever you need more. See [Plans, usage and limits](/help/plans-usage-and-limits)." },
            ],
          },
          {
            type: "note",
            text: "You can skip details and come back to them. Profile, forwarding and plan settings are all in [Settings](/settings).",
          },
        ],
      },
      {
        id: "later",
        heading: "Change anything later",
        blocks: [
          {
            type: "list",
            items: [
              "Name, email addresses and phone numbers: [Your profile](/help/your-profile).",
              "Your Tab Up email and text number: [Your Tab Up email and number](/help/forwarding-addresses-and-phone-number).",
              "Light or dark look: [Dark mode and appearance](/help/dark-mode-and-appearance).",
              "Your plan: [Change or manage your plan](/help/change-or-manage-your-plan).",
            ],
          },
        ],
      },
    ],
    appLinks: [
      { label: "Profile settings", href: "/settings/profile" },
      { label: "Appearance settings", href: "/settings/appearance" },
      { label: "Plan and billing", href: "/settings/billing" },
    ],
    related: ["first-week-checklist", "your-profile", "forwarding-addresses-and-phone-number", "dark-mode-and-appearance"],
    askPrompts: ["Why do you need my phone number?", "How do I save Tab Up to my contacts?", "Can I change my plan later?"],
  },

  // ─── Adding expenses ──────────────────────────────────────────────────────
  {
    slug: "scan-or-upload-a-receipt",
    title: "Scan or upload a receipt",
    summary: "Use the camera, upload a photo or PDF, or drag a file onto the page.",
    category: "adding-expenses",
    keywords: ["scan", "camera", "photo", "upload", "pdf", "drag", "drop", "picture", "receipt", "add", "multiple photos", "pages", "group", "combine", "same expense", "repair"],
    sections: [
      {
        id: "camera",
        heading: "Scan with your camera",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open home", body: "Go to the [home screen](/)." },
              { title: "Tap the camera or the + button", body: "Allow camera access if your browser asks." },
              { title: "Frame the whole receipt", body: "Keep it flat and well lit, then take the photo." },
              { title: "Wait a moment", body: "Tab Up reads the vendor, date, total and line items and saves the receipt." },
            ],
          },
        ],
      },
      {
        id: "upload",
        heading: "Upload a photo or PDF",
        blocks: [
          {
            type: "p",
            text: "Choose **Add Expense**, then pick one or more files from your device. Images and PDFs both work, and you can add several at once. Each file shows its progress in the upload queue.",
          },
          { type: "tip", text: "On a computer, drag files straight onto the page. You will see a **Drop an Expense** prompt." },
        ],
      },
      {
        id: "multi-photo",
        heading: "Several photos of one expense",
        blocks: [
          {
            type: "p",
            text: "Some purchases take more than one photo, like a long receipt, a repair order with several pages, or an invoice with a separate itemized sheet. When you add several photos at once, Tab Up looks at them and **groups the ones that belong together into a single expense**. Photos of different purchases stay separate.",
          },
          {
            type: "steps",
            items: [
              { title: "Add all the photos together", body: "Choose **Add Expense** and select every photo in one go, or drag them onto the page together." },
              { title: "Let Tab Up sort them", body: "The upload queue shows which photos were combined, for example \"3 pages\". Each group is read as one receipt, so you get one vendor, one total and one set of line items." },
              { title: "Open the expense", body: "Use the page arrows in the viewer to flip through every photo. See [Receipt details and editing](/help/receipt-details-and-editing)." },
            ],
          },
          {
            type: "note",
            text: "Grouping only applies to photos added in the same batch. PDFs are never combined, and each one is saved as its own expense. If Tab Up is unsure whether two photos match, it keeps them separate.",
          },
          {
            type: "p",
            text: "The same grouping works when you [text photos](/help/text-a-receipt) or [forward an email](/help/forward-email-receipts) with several images.",
          },
        ],
      },
      {
        id: "after",
        heading: "After it is saved",
        blocks: [
          {
            type: "list",
            items: [
              "Open the receipt to check the details. See [Receipt details and editing](/help/receipt-details-and-editing).",
              "If a group looks wrong, delete the expense and add the photos again, or add them in separate batches so they are not combined.",
              "If the same purchase was added twice, a duplicate badge appears. See [Duplicate receipts](/help/duplicate-receipts).",
            ],
          },
        ],
      },
    ],
    appLinks: [{ label: "Add a receipt", href: "/" }],
    related: ["add-an-expense-manually", "text-a-receipt", "forward-email-receipts"],
    askPrompts: ["How do I upload several receipts at once?", "How do I add a multi-page receipt?", "Can I upload a PDF?"],
  },
  {
    slug: "add-an-expense-manually",
    title: "Add an expense manually",
    summary: "Enter a purchase by hand when you do not have a receipt.",
    category: "adding-expenses",
    keywords: ["manual", "type", "enter", "cash", "no receipt", "entry"],
    sections: [
      {
        id: "steps",
        heading: "Create a manual entry",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Add Expense", body: "From the [home screen](/), choose the + button, then **Manual Entry**." },
              { title: "Open the new entry", body: "Tab Up creates a blank **New Entry** straight away and opens it for editing. It already appears in Activity." },
              { title: "Fill in the basics", body: "Change the **vendor name** and **total amount**. Add a date, tags, group or notes if you like." },
              { title: "Save", body: "Save your changes. Until you edit it, the entry keeps the name New Entry." },
            ],
          },
          {
            type: "tip",
            text: "Found the paper receipt later? Open the entry and attach the photo or PDF. Tab Up can fill in the line items and correct the total.",
          },
        ],
      },
      {
        id: "assistant",
        heading: "Or ask the assistant",
        blocks: [
          {
            type: "p",
            text: "Tell the assistant something like \"Add $18.40 at Blue Bottle yesterday\". It creates the entry and offers to attach the receipt. See [What to ask the assistant](/help/what-to-ask-the-assistant).",
          },
        ],
      },
    ],
    appLinks: [{ label: "Add an expense", href: "/" }],
    related: ["scan-or-upload-a-receipt", "receipt-details-and-editing"],
    askPrompts: ["How do I add a cash purchase?", "Can I attach a receipt later?", "What fields are required?"],
  },
  {
    slug: "log-mileage",
    title: "Log mileage",
    summary: "Track business trips and get a reimbursement amount at the IRS rate.",
    category: "adding-expenses",
    keywords: ["mileage", "miles", "trip", "drive", "driving", "irs", "reimbursement", "car", "gas", "travel"],
    sections: [
      {
        id: "steps",
        heading: "Add a mileage entry",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Add Expense", body: "From the [home screen](/), choose the + button, then **Mileage**." },
              { title: "Enter the route", body: "Type a start and end address. Tab Up finds the driving distance." },
              { title: "Save", body: "The entry is saved with the amount calculated from the IRS mileage rate." },
            ],
          },
          {
            type: "note",
            text: "Mileage entries are tagged **Mileage Entry** and count toward travel and transportation totals.",
          },
        ],
      },
      {
        id: "assistant",
        heading: "Ask the assistant",
        blocks: [
          {
            type: "p",
            text: "You can also say \"Log 24 miles from my office to the airport\". Tab Up reports what the app calculates but does not give tax advice, so check with a professional about what is deductible.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Add mileage", href: "/" }],
    related: ["add-an-expense-manually", "tags-and-categories"],
    askPrompts: ["What rate does mileage use?", "How do I log a round trip?", "Where do mileage entries show up?"],
  },
  {
    slug: "text-a-receipt",
    title: "Text a receipt",
    summary: "Send a photo or a short message to your Tab Up number from your phone.",
    category: "adding-expenses",
    keywords: ["text", "sms", "message", "phone", "mms", "send", "photo"],
    sections: [
      {
        id: "setup",
        heading: "One-time setup",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Add your phone number", body: "Go to [Settings, Profile](/settings/profile) and add the number you text from, so Tab Up knows the messages are yours." },
              { title: "Open Forwarding settings", body: "Go to [Settings, Forwarding](/settings/forwarding)." },
              { title: "Save the Tab Up number", body: "Copy the Tab Up number shown under **Text expenses to**, or choose **Add to Contacts** to save it with your Tab Up email address in one tap." },
            ],
          },
        ],
      },
      {
        id: "use",
        heading: "Send a receipt",
        blocks: [
          {
            type: "list",
            items: [
              "Text a **photo** of the receipt and it is added like any other.",
              "Text **several photos in one message** and Tab Up groups the ones that belong to the same expense, such as every page of a repair invoice. Photos of other purchases in that message are saved as separate expenses.",
              "Text a short note like \"Lunch $14 at Chipotle\" to create a manual entry.",
              "You can also ask simple questions about your spending by text.",
            ],
          },
          { type: "note", text: "Messages from numbers that are not saved in your account are ignored." },
        ],
      },
    ],
    appLinks: [
      { label: "Profile settings", href: "/settings/profile" },
      { label: "Forwarding settings", href: "/settings/forwarding" },
    ],
    related: ["forwarding-addresses-and-phone-number", "your-profile", "forward-email-receipts"],
    askPrompts: ["Which number do I text?", "Can I text from a second phone?", "Why was my text ignored?"],
  },
  {
    slug: "forward-email-receipts",
    title: "Forward email receipts",
    summary: "Forward order confirmations to your personal Tab Up address.",
    category: "adding-expenses",
    keywords: ["email", "forward", "inbox", "order", "confirmation", "gmail", "outlook", "address", "alias"],
    sections: [
      {
        id: "find-address",
        heading: "Find your address",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Forwarding settings", body: "Go to [Settings, Forwarding](/settings/forwarding)." },
              { title: "Copy your address", body: "Use the copy button next to your personal Tab Up email address." },
            ],
          },
        ],
      },
      {
        id: "forward",
        heading: "Forward a receipt",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the receipt email", body: "Any order confirmation or e-receipt works." },
              { title: "Forward it to your Tab Up address", body: "Attachments and the email body are both read." },
              { title: "Check Activity", body: "The receipt shows up on your [home screen](/) within a minute or two." },
            ],
          },
          {
            type: "note",
            text: "If one email has several photo attachments, Tab Up groups the photos that belong to the same expense into one receipt and keeps the rest separate. PDF attachments are always saved as their own expense.",
          },
          {
            type: "tip",
            text: "Your personal address works from any email account, so you can forward from any inbox. To have your other email addresses recognized as you, add them in [Settings, Profile](/settings/profile).",
          },
        ],
      },
      {
        id: "auto",
        heading: "Automatic forwarding",
        blocks: [
          {
            type: "p",
            text: "Most email apps let you create a rule that forwards messages from a store or from words like \"receipt\" automatically. Point the rule at your Tab Up address.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Forwarding settings", href: "/settings/forwarding" }],
    related: ["forwarding-addresses-and-phone-number", "your-profile", "receipt-did-not-show-up"],
    askPrompts: ["Where is my forwarding address?", "Can I forward from two email accounts?", "My forwarded email did not show up"],
  },
  {
    slug: "duplicate-receipts",
    title: "Duplicate receipts",
    summary: "What the duplicate badge means and how to resolve it.",
    category: "adding-expenses",
    keywords: ["duplicate", "twice", "same", "repeat", "double", "copy"],
    sections: [
      {
        id: "what",
        heading: "What a duplicate is",
        blocks: [
          {
            type: "p",
            text: "When a new receipt looks like one you already have (same vendor, date and amount, for example), Tab Up flags it as a **potential duplicate** so your totals are not counted twice.",
          },
        ],
      },
      {
        id: "resolve",
        heading: "Review a flagged receipt",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Look for the badge", body: "Flagged receipts show a duplicate badge in [Activity](/)." },
              { title: "Tap the badge", body: "A comparison opens with the reason it was flagged and the original receipt." },
              { title: "Decide", body: "Keep both if they are really two purchases, or delete the extra one." },
            ],
          },
          { type: "note", text: "The assistant checks for duplicates too, and will tell you if it finds one instead of creating a second entry." },
        ],
      },
    ],
    appLinks: [{ label: "Open Activity", href: "/" }],
    related: ["receipt-details-and-editing", "scan-or-upload-a-receipt"],
    askPrompts: ["Why was my receipt flagged?", "How do I delete a duplicate?", "Can I keep both?"],
  },

  // ─── Find and understand ──────────────────────────────────────────────────
  {
    slug: "search-your-receipts",
    title: "Search your receipts",
    summary: "Find a purchase by vendor, item, tag or even a description.",
    category: "find-and-understand",
    keywords: ["search", "find", "look", "filter", "item", "vendor", "semantic"],
    sections: [
      {
        id: "search",
        heading: "Use the search bar",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open search", body: "On the [home screen](/), tap the search icon." },
              { title: "Type what you remember", body: "A store name, an item, a tag, or a description such as \"paint\" all work." },
              { title: "Open a result", body: "Tap any receipt to see its full details." },
            ],
          },
          {
            type: "p",
            text: "Search covers vendor names, notes, tags and individual line items. It looks through whichever tab you are on, **Activity** or **Signals**.",
          },
          {
            type: "note",
            text: "Searching by meaning, such as finding \"coffee\" when a receipt says \"Starbucks\", is **AI deep search** and counts toward your monthly allowance. Basic search is unlimited. See [Plans, usage and limits](/help/plans-usage-and-limits).",
          },
        ],
      },
      {
        id: "assistant",
        heading: "Search by asking",
        blocks: [
          {
            type: "p",
            text: "The assistant can read the original receipt image, so you can ask for details that are not in the line items, like \"What paint color did I buy last month?\".",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open home", href: "/" }],
    related: ["receipt-details-and-editing", "what-to-ask-the-assistant"],
    askPrompts: ["How do I search by item?", "Can I search inside a receipt?", "How do I find a receipt from a store?"],
  },
  {
    slug: "receipt-details-and-editing",
    title: "Receipt details and editing",
    summary: "Open a receipt to review line items, fix mistakes and add notes.",
    category: "find-and-understand",
    keywords: ["edit", "details", "line items", "fix", "correct", "total", "notes", "tax", "tip", "delete", "viewer", "zoom", "pages", "page counter", "next page", "multiple photos"],
    sections: [
      {
        id: "open",
        heading: "Open a receipt",
        blocks: [
          { type: "p", text: "Tap any receipt in [Activity](/) to see the original image or PDF alongside the details Tab Up read from it." },
        ],
      },
      {
        id: "pages",
        heading: "Expenses with more than one photo",
        blocks: [
          {
            type: "p",
            text: "When an expense was made from several photos, the viewer shows a page counter such as **1 / 3** with previous and next arrows. It sits right next to the zoom in and zoom out buttons.",
          },
          {
            type: "steps",
            items: [
              { title: "Open the receipt", body: "Tap it in [Activity](/) to open the viewer." },
              { title: "Flip through the pages", body: "Tap the right arrow for the next photo and the left arrow to go back. The counter shows where you are." },
              { title: "Zoom as usual", body: "Zoom in or out on any page. Single-photo expenses do not show a counter." },
            ],
          },
          {
            type: "note",
            text: "The vendor, total and line items come from all the pages together, so a multi-page invoice is one expense with one total.",
          },
        ],
      },
      {
        id: "what-you-see",
        heading: "What you will see",
        blocks: [
          {
            type: "list",
            items: [
              "Vendor, date and total",
              "Line items with quantity, price and any discounts",
              "Subtotal, tax and tip when the receipt shows them",
              "Tags, group and notes",
            ],
          },
        ],
      },
      {
        id: "fix",
        heading: "Fix something that looks wrong",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the receipt", body: "Find it in Activity or by search." },
              { title: "Edit the field", body: "Change the vendor, date, total, tags, group or notes." },
              { title: "Save", body: "Totals and signals update to match." },
            ],
          },
          { type: "tip", text: "Not sure why a number is off? Ask the assistant while the receipt is open. It can re-read the original image." },
        ],
      },
      {
        id: "delete",
        heading: "Delete a receipt",
        blocks: [
          {
            type: "p",
            text: "Use the delete action on the receipt, or ask the assistant. The assistant never deletes on its own: it shows a confirmation card and only removes the receipt when you confirm.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Activity", href: "/" }],
    related: ["wrong-total-or-missing-items", "tags-and-categories"],
    askPrompts: ["How do I change the total?", "How do I see all pages of a receipt?", "How do I delete this receipt?"],
  },
  {
    slug: "export-to-csv",
    title: "Export to CSV",
    summary: "Download your transactions, or a tracker's expenses, as a spreadsheet.",
    category: "find-and-understand",
    keywords: ["export", "csv", "spreadsheet", "excel", "download", "report", "taxes", "accountant", "tracker", "signal"],
    sections: [
      {
        id: "signal",
        heading: "Download from a tracker",
        blocks: [
          {
            type: "p",
            text: "Open a tracker from [Signals on home](/?tab=signals) and choose the **Download expenses as CSV** button on its page. You get the expenses that tracker is counting.",
          },
        ],
      },
      {
        id: "assistant",
        heading: "Export with the assistant",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the assistant", body: "Tap the chat button from any screen." },
              { title: "Say what you want", body: "For example \"Export all transactions between March 1 and March 31\" or \"CSV of my Home Depot purchases\"." },
              { title: "Download the file", body: "The assistant confirms the range, the row count and total, then shows a download button." },
            ],
          },
          {
            type: "note",
            text: "Very large exports can be truncated. The assistant tells you when that happens so you can narrow the range.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open home", href: "/" }],
    related: ["what-to-ask-the-assistant", "groups-and-projects"],
    askPrompts: ["How do I export last month?", "Can I export one group?", "What columns are in the CSV?"],
  },
  {
    slug: "filter-and-sort-your-activity",
    title: "Filter and sort your activity",
    summary: "Narrow your receipts by vendor, group or tag, and choose how they are ordered.",
    category: "find-and-understand",
    keywords: ["filter", "sort", "order", "vendor", "group", "tag", "no group", "receipt date", "date added", "newest", "clear", "activity"],
    sections: [
      {
        id: "filter",
        heading: "Filter your receipts",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the filter", body: "On the Activity tab of the [home screen](/), choose the filter button to open **Filter & sort**." },
              { title: "Pick what to show", body: "Choose one or more **vendors**, **groups** or **tags**. Under groups, **No group** shows receipts that are not in a group yet." },
              { title: "Apply", body: "Choose **Apply**. Use **Clear** in the dialog to start over." },
            ],
          },
          {
            type: "p",
            text: "Active filters show as chips above your list. Remove one chip to drop that filter, or clear them all at once.",
          },
        ],
      },
      {
        id: "sort",
        heading: "Change the order",
        blocks: [
          {
            type: "p",
            text: "In **Filter & sort**, use **Sort by** to order the list by **Receipt date** (the date on the receipt) or **Date added** (when it was added to Tab Up).",
          },
          {
            type: "tip",
            text: "Use Date added to review what you captured most recently, even if the purchases happened weeks ago.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Activity", href: "/" }],
    related: ["search-your-receipts", "groups-and-projects", "tags-and-categories"],
    askPrompts: ["How do I filter by group?", "How do I find receipts with no group?", "How do I sort by date added?"],
  },

  // ─── Organize ───────���─────────────────────────────────────────────────────
  {
    slug: "tags-and-categories",
    title: "Tags and categories",
    summary: "Label receipts so spending questions and alerts are accurate.",
    category: "organize",
    keywords: ["tag", "tags", "category", "label", "categorize", "organize"],
    sections: [
      {
        id: "about",
        heading: "How tags work",
        blocks: [
          {
            type: "p",
            text: "Tags are short labels, like Groceries or Travel. They are applied when receipts are read, and you can change them any time. Tags are one of the best signals for [budget alerts](/help/budget-alerts-and-trackers) and for answering \"how much did I spend on...\" questions.",
          },
        ],
      },
      {
        id: "edit",
        heading: "Change a receipt's tags",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the receipt", body: "Tap it in [Activity](/)." },
              { title: "Open the tag manager", body: "Tap the tags on the receipt to edit them." },
              { title: "Add or remove tags", body: "Type a tag and press **Enter** to add it. Tags can be up to 30 characters. Suggestions come from tags you have already used. Tap the x on a tag to remove it." },
              { title: "Save", body: "Your changes apply when you save." },
            ],
          },
          { type: "tip", text: "Ask the assistant: \"Tag all my Costco receipts as Groceries\"." },
          {
            type: "p",
            text: "You can also filter Activity by tag. See [Filter and sort your activity](/help/filter-and-sort-your-activity). A tracker's expense table shows a **Tags** column too.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Activity", href: "/" }],
    related: ["groups-and-projects", "budget-alerts-and-trackers"],
    askPrompts: ["How do I add a tag?", "What is the difference between a tag and a group?", "Can the assistant tag for me?"],
  },
  {
    slug: "groups-and-projects",
    title: "Groups and projects",
    summary: "Gather receipts for a trip, client or project under one color-coded group.",
    category: "organize",
    keywords: ["group", "groups", "project", "client", "trip", "folder", "color"],
    sections: [
      {
        id: "create",
        heading: "Create a group",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Groups settings", body: "Go to [Settings, Groups](/settings/groups)." },
              { title: "Add a group", body: "Choose the add button, then give it a name and pick a color." },
              { title: "Save", body: "The group is ready to use." },
            ],
          },
          {
            type: "tip",
            text: "You can also create a group while editing a receipt. Use the add-group chip in the receipt's group picker.",
          },
        ],
      },
      {
        id: "assign",
        heading: "Put receipts in a group",
        blocks: [
          {
            type: "p",
            text: "Open a receipt and choose its group, or ask the assistant: \"Put my Lisbon trip receipts in the Lisbon group\". Receipts without a group show **No group**.",
          },
          {
            type: "p",
            text: "To see one group's receipts, filter Activity by group. Choose **No group** to find receipts that have not been sorted yet. See [Filter and sort your activity](/help/filter-and-sort-your-activity).",
          },
          { type: "note", text: "Tags describe what something is. Groups describe what it is for. A receipt can have many tags but one group." },
        ],
      },
    ],
    appLinks: [{ label: "Manage groups", href: "/settings/groups" }],
    related: ["tags-and-categories", "export-to-csv"],
    askPrompts: ["How do I create a group?", "How do I move receipts to a group?", "How much did I spend in one group?"],
  },

  // ─── Signals ──────────────────────────────────────────────────────────────
  {
    slug: "budget-alerts-and-trackers",
    title: "Budget alerts and trackers",
    summary: "Track spending trends and get notified when spending crosses a limit.",
    category: "signals",
    keywords: ["budget", "alert", "limit", "threshold", "track", "tracker", "spending", "monthly", "notify", "signal"],
    sections: [
      {
        id: "what",
        heading: "What they do",
        blocks: [
          {
            type: "list",
            items: [
              "A **tracker** follows the spending that matches what you describe, such as dining out, a store or home repairs. Its page charts **Spend**, **Avg price** and **Purchases** over time.",
              "A **spend alert** is an optional limit you add to a tracker. You are notified when spending passes an amount for a period, such as $500 on dining out this month.",
            ],
          },
          {
            type: "p",
            text: "On home, use the **All**, **Trackers** and **Reminders** filter on the Signals tab to narrow the list.",
          },
        ],
      },
      {
        id: "create",
        heading: "Create one",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the Signals tab", body: "Go to [Signals on home](/?tab=signals) and choose the + button." },
              { title: "Choose Tracker", body: "In **New Signal**, pick **Tracker** (\"Track expense trends and set spend alerts\"). You can also pick **Build with AI** and describe it in chat." },
              { title: "Name it", body: "For example \"Grocery budget\"." },
              { title: "Describe what to track", body: "In **Track**, write a short description such as \"home repairs that may be tax deductible\". Leave it blank to watch total spending." },
              { title: "Narrow it with Only include", body: "Add keywords like a store, a tag or an item (for example groceries, Home Depot, fish). An expense counts only when it fits one of them." },
              { title: "Remove spending with Leave out", body: "Add keywords for things you do not want counted, such as alcohol or gas." },
              { title: "Turn on Spend alert if you want one", body: "Switch on **Spend alert** (\"Notify me over a limit\") and set an amount and period. Leave it off to just watch the trend." },
              { title: "Pick a chart and create the tracker", body: "Choose **Total spend**, **Average price** or **Number of purchases** for the main chart. Tab Up checks new receipts against the tracker automatically." },
            ],
          },
          {
            type: "p",
            text: "Already have a tracker without a limit? Open it and choose **Add spend alert** at the top of its page. See [Your signal's page](/help/your-signals-page).",
          },
          {
            type: "tip",
            text: "Prefer chat? Say \"Alert me if I spend more than $200 at restaurants this week\". The assistant drafts it as a card you can adjust and confirm.",
          },
        ],
      },
      {
        id: "keywords",
        heading: "What a tracker counts",
        blocks: [
          {
            type: "list",
            items: [
              "**Track** is the topic. It can match a whole receipt or just some of its line items.",
              "**Only include** narrows the topic. An expense counts only where it also fits one of these keywords. With no description, these keywords are the topic.",
              "**Leave out** removes spending. A receipt that matches a Leave out keyword is dropped, and when a keyword names individual items, only those items come out of the amount.",
            ],
          },
          {
            type: "p",
            text: "Keywords are plain words. A concept like \"travel\" also counts related spending such as airlines, hotels and mileage. Several keywords in the same field combine, so any match counts.",
          },
          {
            type: "p",
            text: "If a store or tag matches the whole receipt, every item on it counts. If only some items match, only those items count, not the rest of the receipt.",
          },
        ],
      },
      {
        id: "amounts",
        heading: "How tax, discounts and tips are counted",
        blocks: [
          {
            type: "p",
            text: "Trackers count what you actually paid, so the amount for each item is its price after discounts, plus its share of tax and tip.",
          },
          {
            type: "list",
            items: [
              "**Item discounts:** a coupon or markdown attached to an item is subtracted from that item.",
              "**Order-wide discounts:** a discount that applies to the whole receipt, such as a member saving, is spread across the items in proportion to what each one cost.",
              "**Tax and tip:** the receipt's tax and tip are also spread across the items in proportion to what each one cost, so a $10 item carries twice the tax of a $5 item.",
              "**Tax-inclusive prices:** if the item prices already add up to the receipt total, tax and tip are not added again, so nothing is counted twice.",
              "**Tax & other:** when a whole receipt counts and its items do not add up to the total (rounding or a fee, for example), the difference appears as a separate **Tax & other** row so the list still matches the receipt total.",
            ],
          },
          {
            type: "note",
            text: "When only some items on a receipt match, you see just those items, each with its share of discounts, tax and tip.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Signals", href: "/?tab=signals" }],
    related: ["date-reminders-and-return-windows", "create-and-manage-signals", "signal-did-not-fire"],
    askPrompts: ["How do I set a budget alert?", "What is a tracker?", "Can one alert cover several stores?"],
  },
  {
    slug: "date-reminders-and-return-windows",
    title: "Date reminders and return windows",
    summary: "Never miss a return deadline, renewal or warranty date.",
    category: "signals",
    keywords: ["reminder", "return", "deadline", "warranty", "renewal", "subscription", "due", "date", "recurring", "refund"],
    sections: [
      {
        id: "reminders",
        heading: "Date reminders",
        blocks: [
          {
            type: "p",
            text: "A date reminder notifies you ahead of a date you choose, like a warranty ending or a subscription renewing. Set how many days of notice you want. Turn on **recurring** (monthly or annual) for things that repeat, like rent or memberships.",
          },
          {
            type: "p",
            text: "Reminders can hold helpful details such as a return website, a phone number, an email address, a street address or a short note.",
          },
        ],
      },
      {
        id: "return-windows",
        heading: "Return windows",
        blocks: [
          {
            type: "p",
            text: "Tab Up automatically checks each purchase receipt for a likely return deadline based on its return policy, and shows it on the receipt so you can act in time.",
          },
          {
            type: "p",
            text: "The return-window card on the receipt tells you where you stand: the window is **open**, **closing within 3 days**, **closes today**, or already **closed**.",
          },
        ],
      },
      {
        id: "create",
        heading: "Create a reminder",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the Signals tab", body: "Go to [Signals on home](/?tab=signals) and choose the + button." },
              { title: "Choose a date reminder", body: "Give it a label and a due date." },
              { title: "Set notice and repeat", body: "Pick how many days before to be reminded, and whether it repeats." },
              { title: "Save", body: "You will be notified before the date." },
            ],
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Signals", href: "/?tab=signals" }],
    related: ["budget-alerts-and-trackers", "create-and-manage-signals"],
    askPrompts: ["How do I set a return reminder?", "Can a reminder repeat?", "How do I add a phone number to a reminder?"],
  },
  {
    slug: "create-and-manage-signals",
    title: "Create and manage signals",
    summary: "Edit or delete trackers and reminders you have already set up.",
    category: "signals",
    keywords: ["edit", "change", "delete", "manage", "signal", "signals", "update"],
    sections: [
      {
        id: "view",
        heading: "See your signals",
        blocks: [
          { type: "p", text: "Open [Signals on home](/?tab=signals) to see every tracker and reminder. Tap one to open its page. See [Your signal's page](/help/your-signals-page). From there you can also choose **Ask the assistant** to ask about that signal." },
        ],
      },
      {
        id: "edit",
        heading: "Change or delete one",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the signal", body: "Tap it in the list." },
              { title: "Edit the details", body: "Change the name, what it tracks, the **Only include** and **Leave out** keywords, the spend alert, or a reminder's dates and notice period, then save." },
              { title: "Delete if you no longer need it", body: "Use the delete action and confirm." },
            ],
          },
          {
            type: "tip",
            text: "Ask the assistant: \"Make my grocery budget $500\" or \"Remind me a week earlier\". It drafts the change as a card you confirm.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Signals", href: "/?tab=signals" }],
    related: ["your-signals-page", "budget-alerts-and-trackers", "date-reminders-and-return-windows"],
    askPrompts: ["How do I change my budget amount?", "How do I delete a signal?", "How do I see what a signal found?"],
  },
  {
    slug: "your-signals-page",
    title: "Your signal's page",
    summary: "Read a tracker's charts, change the time span, see its expenses and download them.",
    category: "signals",
    keywords: ["tracker", "chart", "charts", "trend", "span", "range", "1W", "1M", "6M", "1Y", "all time", "custom", "spend", "average price", "purchases", "returns", "expenses", "table", "csv", "download"],
    sections: [
      {
        id: "top",
        heading: "At the top",
        blocks: [
          {
            type: "p",
            text: "If the tracker has a spend alert, a card at the top shows how close you are to the limit. If not, you will see **Add spend alert** instead. Choose it to set an amount and period.",
          },
        ],
      },
      {
        id: "charts",
        heading: "Charts and time span",
        blocks: [
          {
            type: "p",
            text: "Charts show **Spend**, **Avg price** and **Purchases**. Use the time span control to switch between **1W**, **1M**, **6M**, **1Y** and **All**, or choose a custom range. Trackers start on **All** so a trend is visible straight away.",
          },
          {
            type: "p",
            text: "Returns appear as a lighter stacked segment on a bar, so you can see what was returned compared with what you kept.",
          },
          {
            type: "note",
            text: "The time span only changes what you see on this page. It does not change the tracker's saved alert period.",
          },
        ],
      },
      {
        id: "expenses",
        heading: "Expenses, download and actions",
        blocks: [
          {
            type: "list",
            items: [
              "**Expenses list:** the purchases the tracker is counting. Switch between **Receipts** (the default, listed first) and **Items** using the toggle above the list. Rows highlight as you hover over them, and clicking one opens its details.",
              "**Receipts view:** one row per receipt, showing the date and how many items counted. Open a row to see those items.",
              "**Items view:** one row per counted line item, so you can see exactly which items make up the total.",
              "**Remove and add back:** use the X on a row to take it out of the tracker's totals. Removed rows move to a **Removed** section at the bottom, where you can add them back.",
              "**Download items:** saves the counted items as a spreadsheet. See [Export to CSV](/help/export-to-csv).",
              "**Edit or delete:** change what the tracker counts or its spend alert, or remove the tracker. See [Create and manage signals](/help/create-and-manage-signals).",
              "**Ask the assistant:** opens the chat with this signal in mind, for example \"Why has this not triggered?\".",
            ],
          },
          {
            type: "p",
            text: "Amounts in the list are what you actually paid, after discounts and including each item's share of tax and tip. See [How tax, discounts and tips are counted](/help/budget-alerts-and-trackers).",
          },
          {
            type: "note",
            text: "If Tab Up cannot tell whether some items fit the tracker, a notice above the list says how many need a closer look.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Signals", href: "/?tab=signals" }],
    related: ["budget-alerts-and-trackers", "create-and-manage-signals", "export-to-csv"],
    askPrompts: ["How do I change the time span?", "How do I add a spend alert?", "How do I download my tracker's expenses?"],
  },

  // ─── Assistant ────────────────────────────────────────────────────────────
  {
    slug: "what-to-ask-the-assistant",
    title: "What to ask the assistant",
    summary: "Spending questions, edits, attachments and what it will not do.",
    category: "assistant",
    keywords: ["assistant", "chat", "ai", "ask", "question", "help", "bot", "attach"],
    sections: [
      {
        id: "open",
        heading: "Open the assistant",
        blocks: [
          { type: "p", text: "Tap the chat button from any screen. On a computer it opens beside the page. On a phone it opens full screen. It always knows which screen you are on." },
        ],
      },
      {
        id: "ask",
        heading: "Things it does well",
        blocks: [
          {
            type: "list",
            items: [
              "**Answer spending questions:** \"How much did I spend on groceries last month?\"",
              "**Find purchases:** \"Show every receipt from Home Depot.\"",
              "**Read the original receipt:** \"What paint color did I buy?\"",
              "**Make edits:** add entries, change totals, tags and groups.",
              "**Set up signals:** describe a limit or reminder and review the draft.",
              "**Export:** ask for a CSV of any range. See [Export to CSV](/help/export-to-csv).",
              "**Explain the app:** ask \"how do I...\" and it links the matching help page.",
            ],
          },
        ],
      },
      {
        id: "attach",
        heading: "Attach a photo or PDF",
        blocks: [
          {
            type: "p",
            text: "Use the paperclip, or drag files onto the chat box (up to 4 at a time). Say \"add this\" to save it as a new expense, or \"attach this to that purchase\" to add it to an existing entry.",
          },
        ],
      },
      {
        id: "limits",
        heading: "Limits and safety",
        blocks: [
          {
            type: "list",
            items: [
              "It only helps with your expenses and how to use Tab Up.",
              "It never deletes anything without your confirmation.",
              "Signals are drafts until you confirm them on the card.",
              "It can explain what your data shows but does not give tax, legal or financial advice.",
            ],
          },
        ],
      },
    ],
    appLinks: [{ label: "Open home", href: "/" }],
    related: ["export-to-csv", "budget-alerts-and-trackers", "contact-support"],
    askPrompts: ["What can you help me with?", "Can you edit my receipts?", "How do I attach a file in chat?"],
  },

  {
    slug: "chat-history",
    title: "Chat history and new chats",
    summary: "Find past conversations with the assistant, start a fresh chat or delete one.",
    category: "assistant",
    keywords: ["chats", "history", "past", "conversation", "previous", "new chat", "delete chat", "clear", "sessions", "saved"],
    sections: [
      {
        id: "find",
        heading: "Find a past chat",
        blocks: [
          {
            type: "p",
            text: "Every conversation with the assistant is saved automatically, including support conversations. Open the **chat history** button on the [home screen](/) to see your chats, newest first, and tap one to pick up where you left off.",
          },
          { type: "note", text: "If you have no conversations yet, the panel shows **No chats yet**." },
        ],
      },
      {
        id: "new",
        heading: "Start a new chat",
        blocks: [
          {
            type: "p",
            text: "Choose **New chat** at the top of the chats panel. A fresh chat is best when you change topics, because the assistant uses the conversation so far to understand what you mean.",
          },
        ],
      },
      {
        id: "delete",
        heading: "Delete a chat",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Find the chat", body: "Open the chats panel." },
              { title: "Delete it", body: "On a computer use the delete button on the row. On a phone, swipe the row to the left." },
              { title: "Confirm", body: "You are asked to confirm, because a deleted chat cannot be brought back." },
            ],
          },
          { type: "tip", text: "Deleting a chat does not delete any receipts, signals or support tickets the assistant helped you with." },
        ],
      },
    ],
    appLinks: [{ label: "Open home", href: "/" }],
    related: ["what-to-ask-the-assistant", "contact-support"],
    askPrompts: ["Where are my old chats?", "How do I start a new chat?", "How do I delete a chat?"],
  },

  // ─── Account ──────────────────────────────────────────────────────────────
  {
    slug: "profile-and-receipt-matching",
    hidden: true,
    title: "Profile and receipt matching",
    summary: "Add your name, cards and addresses so receipts find their way to you.",
    category: "account",
    keywords: ["profile", "name", "card", "address", "matching", "identity", "last four", "account"],
    sections: [
      {
        id: "why",
        heading: "Why it matters",
        blocks: [
          {
            type: "p",
            text: "When a receipt arrives by email, Tab Up uses your name, card last four digits and addresses to confirm it belongs to you. The more you add, the more reliable matching is.",
          },
        ],
      },
      {
        id: "add",
        heading: "Add your details",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Profile settings", body: "Go to [Settings, Profile](/settings/profile)." },
              { title: "Add what you use", body: "Save your name, the last four digits of your cards (with an optional label) and your home or work addresses." },
              { title: "Review later", body: "You can edit or remove any of them at any time." },
            ],
          },
          { type: "note", text: "Only the last four digits of a card are stored. Never enter a full card number." },
        ],
      },
    ],
    appLinks: [{ label: "Profile settings", href: "/settings/profile" }],
    related: ["forwarding-addresses-and-phone-number", "receipt-did-not-show-up"],
    askPrompts: ["Why add my card digits?", "Can I add two addresses?", "Is my card number stored?"],
  },
  {
    slug: "your-profile",
    title: "Your profile",
    summary: "Set your name, email addresses and phone numbers so Tab Up recognizes you.",
    category: "account",
    keywords: ["profile", "name", "email", "alias", "phone", "number", "primary", "identity", "account", "recognized"],
    sections: [
      {
        id: "what",
        heading: "What is on your profile",
        blocks: [
          {
            type: "p",
            text: "Your profile holds the details Tab Up uses to know a receipt is yours. Emails and phone numbers you add here are recognized as you when you forward or text a receipt.",
          },
          {
            type: "list",
            items: [
              "**Full name:** how you appear in Tab Up.",
              "**Email addresses:** your primary email, plus any others you use.",
              "**Phone numbers:** your primary number, plus any others you text from.",
            ],
          },
        ],
      },
      {
        id: "add",
        heading: "Add an email or phone number",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Profile settings", body: "Go to [Settings, Profile](/settings/profile)." },
              { title: "Choose Add email address or Add phone number", body: "Enter it and save. Phone numbers must be 10-digit US numbers." },
              { title: "Use it", body: "Forward from that email or text from that number and Tab Up will know it is you." },
            ],
          },
          {
            type: "tip",
            text: "Texting from a second phone? Add its number here first, or the message will be ignored. See [Text a receipt](/help/text-a-receipt).",
          },
        ],
      },
      {
        id: "primary-email",
        heading: "Change your primary email",
        blocks: [
          {
            type: "p",
            text: "Tap your primary email to change it. This is also your sign-in email, so Tab Up sends a confirmation to the new address first. See [Sign-in email and password](/help/sign-in-email-and-password).",
          },
        ],
      },
    ],
    appLinks: [{ label: "Profile settings", href: "/settings/profile" }],
    related: ["forwarding-addresses-and-phone-number", "text-a-receipt", "sign-in-email-and-password"],
    askPrompts: ["Why add my phone number?", "How do I add a second email?", "Can I change my name?"],
  },
  {
    slug: "sign-in-email-and-password",
    title: "Sign-in email and password",
    summary: "Change the email you sign in with, update your password, or sign out.",
    category: "account",
    keywords: ["password", "change password", "email", "change email", "sign in", "login", "log in", "sign out", "logout", "account", "security"],
    sections: [
      {
        id: "password",
        heading: "Change your password",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Account settings", body: "Go to [Settings, Account](/settings/account)." },
              { title: "Choose Change password", body: "A window opens." },
              { title: "Enter a new password twice", body: "It must be at least 8 characters, and both entries must match." },
              { title: "Save", body: "You will see a Password updated message." },
            ],
          },
        ],
      },
      {
        id: "email",
        heading: "Change your account email",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Account settings", body: "Go to [Settings, Account](/settings/account) and choose the option to change your email." },
              { title: "Enter the new address", body: "Tab Up sends a confirmation email to it." },
              { title: "Confirm from the new inbox", body: "Open the email and follow the link. Until you do, your old email still works." },
            ],
          },
          {
            type: "note",
            text: "If the email does not arrive, check spam and make sure the address is spelled correctly.",
          },
        ],
      },
      {
        id: "sign-out",
        heading: "Sign out",
        blocks: [
          {
            type: "p",
            text: "Choose **Sign out** on [Settings, Account](/settings/account). To remove your account entirely, see [Delete your account](/help/delete-your-account).",
          },
        ],
      },
      {
        id: "auto-sign-out",
        heading: "Automatic sign-out",
        blocks: [
          {
            type: "p",
            text: "To keep your receipts safe, Tab Up signs you out automatically after **7 days without activity**. Sign in again with your email and password and everything is right where you left it.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Account settings", href: "/settings/account" }],
    related: ["your-profile", "delete-your-account", "contact-support"],
    askPrompts: ["How do I change my password?", "How do I change my email?", "I did not get the confirmation email"],
  },
  {
    slug: "forwarding-addresses-and-phone-number",
    title: "Your Tab Up email and number",
    summary: "Find the address and number to send receipts to, and save them to your contacts.",
    category: "account",
    keywords: ["forwarding", "email", "phone", "number", "telnyx", "settings", "inbound", "contacts", "vcard", "save", "address"],
    sections: [
      {
        id: "overview",
        heading: "What is on this screen",
        blocks: [
          {
            type: "list",
            items: [
              "**Email expenses to:** your personal Tab Up email address. Receipts sent here always go to your account, from any email address.",
              "**Text expenses to:** the Tab Up number you text photos and notes to.",
              "**Add to Contacts:** saves both to your phone or computer as a contact named Tab Up.",
            ],
          },
          {
            type: "note",
            text: "If you do not have an address yet, choose **Generate address** to create one.",
          },
        ],
      },
      {
        id: "copy",
        heading: "Copy or save them",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Forwarding settings", body: "Go to [Settings, Forwarding](/settings/forwarding)." },
              { title: "Copy what you need", body: "Tap the address or the number to copy it." },
              { title: "Save to contacts", body: "Choose **Add to Contacts** to download a contact card, then open it to save it. Next time, just message Tab Up from your contacts." },
            ],
          },
          {
            type: "tip",
            text: "To add other emails or phone numbers that should be recognized as you, use [Settings, Profile](/settings/profile). See [Your profile](/help/your-profile).",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Forwarding settings", href: "/settings/forwarding" },
      { label: "Profile settings", href: "/settings/profile" },
    ],
    related: ["forward-email-receipts", "text-a-receipt", "your-profile"],
    askPrompts: ["Where is the number to text?", "How do I save Tab Up to my contacts?", "I do not have a forwarding address"],
  },
  {
    slug: "dark-mode-and-appearance",
    title: "Dark mode and appearance",
    summary: "Switch Tab Up between light and dark, or let it follow your device.",
    category: "account",
    keywords: ["dark mode", "dark", "light", "theme", "appearance", "night", "color", "colour", "system", "display", "brightness", "eyes"],
    sections: [
      {
        id: "options",
        heading: "Your theme options",
        blocks: [
          {
            type: "p",
            text: "Tab Up can be shown in a light or dark color scheme. Pick the one that is most comfortable for where and when you use it.",
          },
          {
            type: "list",
            items: [
              "**Light:** a bright background, best in daylight. This is the default.",
              "**Dark:** a dark background that is easier on the eyes at night.",
              "**System:** Tab Up follows your phone or computer. It switches to dark when your device does, for example at sunset, and back to light again.",
            ],
          },
        ],
      },
      {
        id: "change",
        heading: "Change your theme",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Appearance settings", body: "Go to [Settings, Appearance](/settings/appearance)." },
              { title: "Choose Light, Dark or System", body: "The app changes right away. There is nothing to save." },
            ],
          },
          {
            type: "note",
            text: "Your choice is remembered on the device and browser you set it on. If you use Tab Up on your phone and your computer, set it on each one.",
          },
        ],
      },
      {
        id: "good-to-know",
        heading: "Good to know",
        blocks: [
          {
            type: "list",
            items: [
              "Dark mode applies to the whole signed-in app, including receipts, Signals, Settings and this help center.",
              "The public welcome page has its own light and dark toggle, which is separate from this setting.",
              "Receipt photos, PDFs and forwarded emails keep their original colors so they look exactly like the original.",
              "If the screen still looks light after choosing Dark, make sure you picked **Dark** and not **System**, since System follows your device.",
            ],
          },
        ],
      },
    ],
    appLinks: [{ label: "Appearance settings", href: "/settings/appearance" }],
    related: ["your-profile", "sign-in-email-and-password", "contact-support"],
    askPrompts: ["How do I turn on dark mode?", "Can Tab Up follow my phone's dark mode?", "Why is my receipt photo still bright?"],
  },
  {
    slug: "delete-your-account",
    title: "Delete your account",
    summary: "Permanently remove your account and data.",
    category: "account",
    keywords: ["delete", "account", "remove", "close", "cancel", "data", "privacy"],
    sections: [
      {
        id: "steps",
        heading: "Delete your account",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Account settings", body: "Go to [Settings, Account](/settings/account)." },
              { title: "Choose Delete account", body: "It is the red button below the divider, under Sign out. A confirmation window opens." },
              { title: "Type DELETE to confirm", body: "The button turns on once the word matches." },
            ],
          },
          { type: "note", text: "This cannot be undone. Your account and all associated data are deleted. Export anything you need first. See [Export to CSV](/help/export-to-csv)." },
        ],
      },
    ],
    appLinks: [{ label: "Account settings", href: "/settings/account" }],
    related: ["export-to-csv", "sign-in-email-and-password"],
    askPrompts: ["Can I get my data first?", "Is deleting permanent?", "Where is the delete button?"],
  },

  {
    slug: "plans-usage-and-limits",
    title: "Plans, usage and limits",
    summary: "What Free, Plus, Pro and Max include, what counts toward your monthly usage, and when it resets.",
    category: "account",
    keywords: ["plan", "plans", "free", "plus", "pro", "max", "pricing", "price", "limit", "limits", "usage", "quota", "receipts", "receipt processing", "scans", "ai expense scans", "queries", "ai assistant", "ai deep search", "deep searches", "semantic search", "basic search", "signal creations", "allowance", "monthly", "reset", "billing"],
    sections: [
      {
        id: "plans",
        heading: "What each plan includes",
        blocks: [
          {
            type: "p",
            text: "There are four plans: **Free**, **Plus**, **Pro** and **Max**. Every plan includes unlimited basic search, automatic Signal monitoring and access to all of your existing receipts. Manual entry is always unlimited too. What changes from plan to plan is how many AI expense scans you get, how many Signals you can create and run, and how much AI deep search and AI Assistant use is included.",
          },
          {
            type: "list",
            items: [
              "**Free ($0):** 15 AI expense scans per month, create up to 2 Signals per month, up to 2 active Signals at a time, unlimited basic search, limited AI deep searches and limited AI Assistant queries.",
              "**Plus ($2.99 a month):** 75 AI expense scans per month, create up to 10 Signals per month, up to 5 active Signals at a time, unlimited basic search, more AI deep searches and more AI Assistant queries.",
              "**Pro ($12.99 a month):** 500 AI expense scans per month, create up to 100 Signals per month, up to 60 active Signals at a time, unlimited basic search, expanded AI deep searches and expanded AI Assistant queries.",
              "**Max ($29.99 a month):** 2,000 AI expense scans per month, create up to 200 Signals per month, up to 200 active Signals at a time, unlimited basic search, maximum AI deep searches and maximum AI Assistant queries.",
            ],
          },
          {
            type: "p",
            text: "Basic search is unlimited on every plan. **Automatic Signal monitoring** and **access to your existing receipts** are included on all of them, so moving to a lower plan never hides or removes what you already saved.",
          },
          {
            type: "note",
            text: "Open [Plan and billing](/settings/billing) to see the current price and limits for each plan. That page is always the most up to date.",
          },
        ],
      },
      {
        id: "counts",
        heading: "What counts toward your usage",
        blocks: [
          {
            type: "list",
            items: [
              "**AI expense scans:** each receipt Tab Up reads for you, whether it came from the camera, an upload, a text or a forwarded email. Several photos combined into one expense count as **one scan**. See [Scan or upload a receipt](/help/scan-or-upload-a-receipt).",
              "**AI Assistant queries:** each message you send to the AI Assistant. Support conversations about a problem do not count against your allowance.",
              "**Active Signals:** the budget alerts, trackers and reminders you currently have turned on. This is a count of what is running right now. See [Create and manage signals](/help/create-and-manage-signals).",
              "**Signal creations:** each new Signal you create, whether you build it yourself or the AI Assistant creates it for you. Deleting a Signal frees up an active slot but does not give the creation back, so it still counts for the month.",
              "**AI deep searches:** each time AI search looks for meaning behind your words, such as finding \"coffee\" when a receipt says \"Starbucks\". Basic search is separate and is never limited.",
              "**Manual entries and mileage:** not counted. Add as many as you like.",
            ],
          },
        ],
      },
      {
        id: "check",
        heading: "Check where you stand",
        blocks: [
          {
            type: "p",
            text: "Open [Plan and billing](/settings/billing). **Usage this period** shows a meter for AI expense scans, active Signals, Signal creations, AI Assistant queries and AI deep searches, so you can see how much is left before you reach a limit.",
          },
        ],
      },
      {
        id: "reset",
        heading: "When usage resets",
        blocks: [
          {
            type: "p",
            text: "AI expense scans, Signal creations, AI Assistant queries and AI deep searches reset every month. On Free that is the start of each calendar month. On a paid plan it follows your billing period, so it resets on your renewal date. Active Signals are not a monthly count, they are simply how many you have on right now.",
          },
          {
            type: "tip",
            text: "Running low on AI expense scans? Add expenses by hand with [Add an expense manually](/help/add-an-expense-manually), or combine photos of one purchase so they count as a single scan.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Plan and billing", href: "/settings/billing" }],
    related: ["change-or-manage-your-plan", "usage-limit-reached", "scan-or-upload-a-receipt"],
    askPrompts: ["How many receipts do I have left?", "What does Pro include?", "When does my usage reset?"],
  },
  {
    slug: "change-or-manage-your-plan",
    title: "Change or manage your plan",
    summary: "Upgrade, switch plans, undo a pending change, and update your payment method or invoices.",
    category: "account",
    keywords: ["upgrade", "downgrade", "subscribe", "subscription", "cancel", "payment", "card", "invoice", "invoices", "receipt", "billing", "switch", "plus", "pro", "max", "free", "renew", "renewal", "charge"],
    sections: [
      {
        id: "upgrade",
        heading: "Upgrade",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open Plan and billing", body: "Go to [Settings, Plan and billing](/settings/billing)." },
              { title: "Pick a plan", body: "Choose the plan you want from the plan cards." },
              { title: "Pay securely", body: "On Free you enter payment details in a secure checkout window. If you already have a paid plan, a confirmation window shows what you will be charged today." },
            ],
          },
          { type: "note", text: "An upgrade takes effect right away, so your new limits apply as soon as the payment goes through." },
        ],
      },
      {
        id: "switch",
        heading: "Switch to a lower plan or to Free",
        blocks: [
          {
            type: "p",
            text: "Choose the lower plan on the same page and confirm. Moving down does not cut off what you already paid for. **You keep your current plan until your renewal date**, then move to the new one. The page shows the date and the plan you are moving to.",
          },
        ],
      },
      {
        id: "undo",
        heading: "Changed your mind",
        blocks: [
          {
            type: "p",
            text: "While a change is waiting for your renewal date, choose **Keep my current plan** to cancel it. Your plan stays exactly as it is.",
          },
        ],
      },
      {
        id: "payment",
        heading: "Payment method and invoices",
        blocks: [
          {
            type: "p",
            text: "Choose **Payment method and invoices** on the Plan and billing page. It opens our payment partner's secure portal, where you can update your card, see past invoices and download receipts for your Tab Up subscription.",
          },
          { type: "note", text: "Payment failed or a charge looks wrong? Ask the assistant to send a support ticket. See [Contact support](/help/contact-support)." },
        ],
      },
    ],
    appLinks: [{ label: "Plan and billing", href: "/settings/billing" }],
    related: ["plans-usage-and-limits", "usage-limit-reached", "delete-your-account"],
    askPrompts: ["How do I upgrade?", "How do I cancel my subscription?", "Where are my invoices?"],
  },

  // ─── Troubleshooting ──────────────────────────────────────────────────────
  {
    slug: "receipt-did-not-show-up",
    title: "A receipt did not show up",
    summary: "Checks to run when an uploaded, texted or forwarded receipt is missing.",
    category: "troubleshooting",
    keywords: ["missing", "not showing", "did not arrive", "lost", "forwarded", "texted", "upload failed", "error"],
    sections: [
      {
        id: "upload",
        heading: "If you uploaded it",
        blocks: [
          {
            type: "list",
            items: [
              "Check the upload queue on [home](/). A failed item shows an error you can retry.",
              "Files must be images or PDFs and under the size limit.",
              "Look for a duplicate badge. It may already be in your list.",
              "If you added several photos, they may have been combined into one expense. Open it and use the page arrows in the viewer to see each photo. See [Scan or upload a receipt](/help/scan-or-upload-a-receipt).",
            ],
          },
        ],
      },
      {
        id: "email",
        heading: "If you forwarded an email",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Check the address", body: "Compare it with your address in [Forwarding settings](/settings/forwarding). Copy it from there to avoid typos." },
              { title: "Check the email itself", body: "The receipt should be in the email body or attached as an image or PDF." },
              { title: "Wait a couple of minutes", body: "Then refresh your Activity list." },
            ],
          },
        ],
      },
      {
        id: "text",
        heading: "If you texted it",
        blocks: [
          {
            type: "p",
            text: "Messages from numbers that are not saved on your account are ignored. Add your number in [Settings, Profile](/settings/profile) and send it again.",
          },
        ],
      },
    ],
    appLinks: [
      { label: "Profile settings", href: "/settings/profile" },
      { label: "Forwarding settings", href: "/settings/forwarding" },
      { label: "Open Activity", href: "/" },
    ],
    related: ["forward-email-receipts", "text-a-receipt", "duplicate-receipts", "contact-support"],
    askPrompts: ["Why did my forwarded email not arrive?", "Why did my upload fail?", "Why was my text ignored?"],
  },
  {
    slug: "wrong-total-or-missing-items",
    title: "Wrong total or missing items",
    summary: "How to correct a receipt that was read incorrectly.",
    category: "troubleshooting",
    keywords: ["wrong", "incorrect", "mistake", "missing items", "total", "bad scan", "blurry", "misread"],
    sections: [
      {
        id: "fix",
        heading: "Fix it in three steps",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the receipt", body: "Compare the details with the original image." },
              { title: "Correct the field", body: "Edit the total, date or vendor. See [Receipt details and editing](/help/receipt-details-and-editing)." },
              { title: "Or re-attach a clearer photo", body: "Attaching a sharper copy lets Tab Up read it again and fix line items and totals." },
            ],
          },
          { type: "tip", text: "Retake blurry photos on a flat surface in good light, with the whole receipt in frame." },
          {
            type: "note",
            text: "For a receipt that spans several photos, make sure every page was included. The total is read from all pages together, so a missing page can leave out items or the final amount. Add all the photos in one batch so they are grouped together.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Open Activity", href: "/" }],
    related: ["receipt-details-and-editing", "scan-or-upload-a-receipt"],
    askPrompts: ["How do I fix the total?", "Can you re-read this receipt?", "Why are items missing?"],
  },
  {
    slug: "signal-did-not-fire",
    title: "A signal did not fire",
    summary: "Why a budget alert or reminder may not have notified you.",
    category: "troubleshooting",
    keywords: ["alert", "not working", "no notification", "did not notify", "signal", "budget", "reminder", "missed"],
    sections: [
      {
        id: "checks",
        heading: "Things to check",
        blocks: [
          {
            type: "list",
            items: [
              "**Scope:** do the signal's **Track**, **Only include** and **Leave out** settings match the receipts you expected? A Leave out keyword can drop a receipt or item you meant to count. Open the signal to see what it counted.",
              "**Removed rows:** an expense you removed from the list no longer counts. Check the **Removed** section and add it back if needed.",
              "**Amount and period:** the total may not have reached the limit yet this period. Totals are after discounts and include each item's share of tax and tip, so they can differ from a receipt's pre-tax subtotal.",
              "**Spend alert:** a tracker only notifies you if it has a spend alert. If it does not, open it and choose **Add spend alert**.",
              "**Tags:** receipts count more reliably when they are tagged. See [Tags and categories](/help/tags-and-categories).",
              "**Returns:** returned purchases are tracked separately, so check whether your total is lower than you expect.",
            ],
          },
          { type: "tip", text: "Open the signal and ask the assistant \"Why has this not triggered?\". It can see what the signal is tracking." },
        ],
      },
    ],
    appLinks: [{ label: "Open Signals", href: "/?tab=signals" }],
    related: ["budget-alerts-and-trackers", "create-and-manage-signals"],
    askPrompts: ["Why has this not triggered?", "How close am I to the limit?", "Which receipts does this count?"],
  },
  {
    slug: "contact-support",
    title: "Contact support",
    summary: "Chat with the assistant to troubleshoot, and send a support ticket if you still need help.",
    category: "troubleshooting",
    keywords: ["support", "contact", "help", "ticket", "bug", "problem", "issue", "human", "email support", "talk to someone"],
    sections: [
      {
        id: "start",
        heading: "Start with the assistant",
        blocks: [
          {
            type: "p",
            text: "Open the assistant and describe what is going wrong. It can look at your receipts, signals and forwarding setup, and fix many problems for you on the spot.",
          },
          {
            type: "steps",
            items: [
              { title: "Open the assistant", body: "Use the chat button, or choose Contact support from the Help center." },
              { title: "Describe the problem", body: "Say what you expected and what happened instead." },
              { title: "Follow its suggestions", body: "It may check your setup or offer to make a change. Changes that delete things always ask you first." },
            ],
          },
        ],
      },
      {
        id: "ticket",
        heading: "Send a support ticket",
        blocks: [
          {
            type: "p",
            text: "If the assistant cannot solve it, ask it to send a ticket, or say something like \"I need to talk to a person\". It drafts the ticket for you, including a summary and what it found while troubleshooting.",
          },
          {
            type: "steps",
            items: [
              { title: "Review the draft", body: "You can edit the subject, details and the email we reply to." },
              { title: "Submit it", body: "Nothing is sent until you confirm." },
              { title: "Watch your email", body: "A confirmation goes to the email address on the ticket, and our team replies to that same address. Check your inbox, and your spam folder if you do not see it." },
            ],
          },
          {
            type: "tip",
            text: "Include what you already tried and, if relevant, which receipt or signal is affected. It helps us reply faster.",
          },
        ],
      },
    ],
    appLinks: [{ label: "Help center", href: "/help" }],
    related: ["receipt-did-not-show-up", "what-to-ask-the-assistant"],
    askPrompts: ["I need to talk to a person", "Something is not working", "Send a support ticket"],
  },
  {
    slug: "my-support-tickets",
    title: "Track and update your support tickets",
    summary: "See the status of tickets you sent, add details or screenshots, and close them when solved.",
    category: "troubleshooting",
    keywords: ["ticket", "tickets", "support", "status", "new", "in progress", "closed", "reply", "screenshot", "attach", "edit", "close", "resolved", "my tickets"],
    sections: [
      {
        id: "find",
        heading: "Find your tickets",
        blocks: [
          {
            type: "p",
            text: "Open [My tickets](/help/tickets). Every ticket you have sent is listed with its number, subject, date and status. If you have not sent any, the page says so.",
          },
        ],
      },
      {
        id: "status",
        heading: "What the statuses mean",
        blocks: [
          {
            type: "list",
            items: [
              "**New:** we have your ticket and have not started on it yet.",
              "**In Progress:** our team is working on it. Updates may also arrive by email.",
              "**Closed:** the ticket is resolved and no longer active.",
            ],
          },
        ],
      },
      {
        id: "update",
        heading: "Add details or screenshots",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Open the ticket", body: "Tap it in your list. You will see the category, urgency, the date sent and the email replies go to." },
              { title: "Choose the edit button", body: "Editing is available while the ticket is **Open**." },
              { title: "Update and save", body: "Change the subject or details, or attach screenshots (each under 5 MB). Choose **Save changes**." },
            ],
          },
          { type: "tip", text: "A screenshot of the problem usually gets you an answer faster. You can also attach images while chatting with the assistant, and they are added to the ticket for you." },
        ],
      },
      {
        id: "close",
        heading: "Close a ticket",
        blocks: [
          {
            type: "p",
            text: "Fixed it yourself, or no longer need help? Choose **Close ticket** and confirm to mark it as resolved. Choose **Keep open** to leave it as it is. Use **Ask AI** on a ticket to talk it over with the assistant.",
          },
        ],
      },
    ],
    appLinks: [{ label: "My tickets", href: "/help/tickets" }],
    related: ["contact-support", "chat-history", "what-to-ask-the-assistant"],
    askPrompts: ["Where are my tickets?", "How do I add a screenshot to a ticket?", "How do I close a ticket?"],
  },
  {
    slug: "usage-limit-reached",
    title: "I reached a usage limit",
    summary: "What to do when Tab Up says you are out of AI expense scans, active Signals, Signal creations, AI Assistant queries or AI deep searches.",
    category: "troubleshooting",
    keywords: ["limit", "limit reached", "out of scans", "no scans left", "out of receipts", "upgrade", "blocked", "cannot add", "quota", "assistant limit", "signal limit", "signal creation limit", "search limit", "deep search limit", "semantic search", "maximum"],
    sections: [
      {
        id: "what",
        heading: "What you will see",
        blocks: [
          {
            type: "p",
            text: "When you use up one of your plan's limits, a window explains which limit you hit, how much you have used, and how the next plan compares. Nothing already saved is lost or locked.",
          },
          {
            type: "list",
            items: [
              "**Out of AI expense scans:** new photos, PDFs, texts and emails cannot be read by AI until the limit resets or you upgrade. Basic search and your existing receipts are unaffected.",
              "**Out of AI Assistant queries:** the AI Assistant pauses until the limit resets or you upgrade. Support conversations still work.",
              "**Out of active Signals:** you cannot turn on another Signal until you delete one, or upgrade.",
              "**Out of Signal creations:** you cannot create another Signal this month, even if you have free slots, until the limit resets or you upgrade. Your running Signals keep working.",
              "**Out of AI deep searches:** AI deep search pauses until the limit resets or you upgrade. Basic search still works and is unlimited.",
            ],
          },
        ],
      },
      {
        id: "options",
        heading: "Your options",
        blocks: [
          {
            type: "steps",
            items: [
              { title: "Enter it manually", body: "On a receipt limit, choose **Enter manually** in the window. Manual entries are unlimited. See [Add an expense manually](/help/add-an-expense-manually)." },
              { title: "Free up a signal", body: "Delete one you no longer need. See [Create and manage signals](/help/create-and-manage-signals)." },
              { title: "Wait for the reset", body: "Monthly limits reset every month. See [Plans, usage and limits](/help/plans-usage-and-limits)." },
              { title: "Upgrade", body: "Upgrading applies the new limits right away. See [Change or manage your plan](/help/change-or-manage-your-plan)." },
            ],
          },
        ],
      },
    ],
    appLinks: [{ label: "Plan and billing", href: "/settings/billing" }],
    related: ["plans-usage-and-limits", "change-or-manage-your-plan", "contact-support"],
    askPrompts: ["Why can't I upload a receipt?", "How do I get more receipts?", "Why can't I create a signal?"],
  },
]

export const HELP_ARTICLES: HelpArticle[] = ALL_HELP_ARTICLES.filter((article) => !article.hidden)

// ─── Lookups ────────────────────────────────────────────────────────────────

const ARTICLES_BY_SLUG = new Map(HELP_ARTICLES.map((a) => [a.slug, a]))

export function getArticle(slug: string): HelpArticle | undefined {
  return ARTICLES_BY_SLUG.get(slug)
}

export function getCategory(id: HelpCategoryId) {
  return HELP_CATEGORIES.find((c) => c.id === id)!
}

export function articlesByCategory(id: HelpCategoryId): HelpArticle[] {
  return HELP_ARTICLES.filter((a) => a.category === id)
}

/** Scores every article against the query. Title hits matter most, then
 * keywords, then summary and section headings. Returns best matches first. */
export function searchArticles(query: string, limit = 50): HelpArticle[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length > 1)
  if (terms.length === 0) return HELP_ARTICLES.slice(0, limit)

  return HELP_ARTICLES.map((article) => {
    const title = article.title.toLowerCase()
    const summary = article.summary.toLowerCase()
    const keywords = article.keywords.join(" ").toLowerCase()
    const headings = article.sections.map((s) => s.heading.toLowerCase()).join(" ")
    let score = 0
    for (const term of terms) {
      if (title.includes(term)) score += 6
      if (keywords.includes(term)) score += 4
      if (summary.includes(term)) score += 2
      if (headings.includes(term)) score += 1
    }
    return { article, score }
  })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.article)
}

/** Turns `[text](href)` into "text (href)" so the model sees the link target
 * without the markup. */
function stripLinkMarkup(text: string): string {
  return text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)").replace(/\*\*([^*]+)\*\*/g, "$1")
}

/** Compact plain text of an article, for the assistant's context and tool. */
export function articleToPlainText(article: HelpArticle): string {
  const lines: string[] = [`# ${article.title}`, article.summary]
  for (const section of article.sections) {
    lines.push("", `## ${section.heading}`)
    for (const block of section.blocks) {
      if (block.type === "p") lines.push(stripLinkMarkup(block.text))
      else if (block.type === "tip") lines.push(`Tip: ${stripLinkMarkup(block.text)}`)
      else if (block.type === "note") lines.push(`Note: ${stripLinkMarkup(block.text)}`)
      else if (block.type === "list") block.items.forEach((item) => lines.push(`- ${stripLinkMarkup(item)}`))
      else if (block.type === "steps")
        block.items.forEach((item, i) =>
          lines.push(`${i + 1}. ${item.title}${item.body ? `: ${stripLinkMarkup(item.body)}` : ""}`),
        )
    }
  }
  if (article.appLinks.length) {
    lines.push("", "Open in app: " + article.appLinks.map((l) => `${l.label} (${l.href})`).join(", "))
  }
  return lines.join("\n")
}

/** One line per article. Embedded in the system prompt so the model always
 * knows which pages exist and can pick a slug without searching. */
export function helpIndexForPrompt(): string {
  return HELP_ARTICLES.map((a) => `- ${a.slug} | ${a.title} | ${a.summary}`).join("\n")
}

/** Dev-only sanity check: unique slugs, valid related slugs and link shapes. */
export function validateHelpArticles(): string[] {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const article of HELP_ARTICLES) {
    if (seen.has(article.slug)) problems.push(`Duplicate slug: ${article.slug}`)
    seen.add(article.slug)
    for (const slug of article.related) {
      if (!ARTICLES_BY_SLUG.has(slug)) problems.push(`${article.slug}: unknown related slug "${slug}"`)
    }
    for (const link of article.appLinks) {
      if (!link.href.startsWith("/")) problems.push(`${article.slug}: appLink must be internal: ${link.href}`)
    }
    const text = JSON.stringify(article.sections)
    for (const match of text.matchAll(/\]\(\/help\/([a-z0-9-]+)\)/g)) {
      // /help/tickets is an app page, not an article slug.
      if (match[1] !== "tickets" && !ARTICLES_BY_SLUG.has(match[1])) {
        problems.push(`${article.slug}: broken help link /help/${match[1]}`)
      }
    }
  }
  return problems
}
