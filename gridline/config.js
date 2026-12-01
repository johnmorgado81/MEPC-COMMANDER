// Gridline private environment config.
// Nothing here is secret: an OAuth *client ID* is public by design.
// Never put a client secret, API key with write access, or token in this file.
export const CONFIG = {
  APP_NAME: 'Gridline Private',
  // Google Cloud Console > APIs & Services > Credentials > OAuth client ID (Web application)
  GOOGLE_CLIENT_ID: 'REPLACE_WITH_GOOGLE_OAUTH_CLIENT_ID.apps.googleusercontent.com',
  // Only this Google account can use the app. Any other account is signed out immediately.
  ALLOWED_EMAIL: 'REPLACE_WITH_YOUR_GMAIL_ADDRESS',
  // Drive objects the app creates (drive.file scope: app can only see files it created).
  DRIVE_FOLDER_NAME: 'Gridline Private',
  REGISTER_NAME: 'Gridline Opportunity Register',
  // Default Gmail search for the Inbox view.
  GMAIL_QUERY: 'newer_than:90d (label:recruit OR recruiter OR "executive search" OR headhunter OR "search firm")',
  // Auto sign-out after this many minutes without activity.
  IDLE_MINUTES: 30,
};
