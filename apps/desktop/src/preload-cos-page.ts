/** Write the stored COS token before the embedded page scripts run. */

/** Matches `COS_PAGE_TOKEN_ARGUMENT` in cos-api.ts. Kept here so this preload does not import Node modules. */
const TOKEN_ARGUMENT = '--dsh-cos-token='

const token = process.argv.find(item => item.startsWith(TOKEN_ARGUMENT))?.slice(TOKEN_ARGUMENT.length)
if (token !== undefined && token !== '') {
  try {
    localStorage.setItem('cos_token', `${token}|String`)
  } catch (error) {
    // A subframe on another origin cannot write this page's storage.
    console.error('COS page token was not stored', error)
  }
}

export {}
