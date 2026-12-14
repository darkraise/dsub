import {
  siNetflix,
  siSpotify,
  siYoutube,
  siYoutubemusic,
  siDropbox,
  siNotion,
  siFigma,
  siGithub,
  siGithubcopilot,
  siDiscord,
  siApple,
  siIcloud,
  siLinear,
  siNordvpn,
  siDuolingo,
  siApplemusic,
  siFramer,
  siTodoist,
  siGoogle,
  siZoom,
  siTwitch,
  siSteam,
  siPatreon,
  siGoogledrive,
  siGmail,
  siVercel,
  siGooglecloud,
  siGooglegemini,
  siAppletv,
  siApplearcade,
  siAsana,
  siAudible,
  siBilibili,
  siBitwarden,
  siClaude,
  siClickup,
  siCloudflare,
  siCoursera,
  siCursor,
  siDeezer,
  siDigitalocean,
  siEvernote,
  siGitlab,
  siGrammarly,
  siHbomax,
  siHeadspace,
  siJetbrains,
  siMedium,
  siNewyorktimes,
  siNeteasecloudmusic,
  siPerplexity,
  siPlaystation,
  siPlex,
  siProtonmail,
  siProtonvpn,
  siRailway,
  siReplit,
  siShopify,
  siSoundcloud,
  siStrava,
  siSupabase,
  siTrello,
  siUdemy,
  siWordpress,
  si1password,
} from 'simple-icons'

function preset(icon: typeof siNetflix, domain: string, category: string, name = icon.title) {
  return { name, icon, domain, category }
}

// Only ship the selected vector icons. Resolving a service never makes a network request.
export const serviceTemplates = [
  preset(siNetflix, 'netflix.com', 'Entertainment'),
  preset(siSpotify, 'spotify.com', 'Entertainment'),
  preset(siYoutube, 'youtube.com', 'Entertainment'),
  preset(siYoutubemusic, 'music.youtube.com', 'Entertainment'),
  preset(siDropbox, 'dropbox.com', 'Cloud storage'),
  preset(siNotion, 'notion.com', 'Productivity'),
  preset(siFigma, 'figma.com', 'Design'),
  preset(siGithub, 'github.com', 'Productivity'),
  preset(siGithubcopilot, 'github.com/features/copilot', 'Productivity'),
  preset(siDiscord, 'discord.com', 'Entertainment'),
  preset(siApple, 'apple.com', 'Other'),
  preset(siIcloud, 'icloud.com', 'Cloud storage'),
  preset(siLinear, 'linear.app', 'Productivity'),
  preset(siNordvpn, 'nordvpn.com', 'Productivity'),
  preset(siDuolingo, 'duolingo.com', 'Productivity'),
  preset(siApplemusic, 'music.apple.com', 'Entertainment'),
  preset(siFramer, 'framer.com', 'Design'),
  preset(siTodoist, 'todoist.com', 'Productivity'),
  preset(siGoogle, 'one.google.com', 'Cloud storage', 'Google One'),
  preset(siGooglecloud, 'cloud.google.com', 'Cloud storage'),
  preset(siGooglegemini, 'gemini.google.com', 'Productivity'),
  preset(siZoom, 'zoom.us', 'Productivity'),
  preset(siTwitch, 'twitch.tv', 'Entertainment'),
  preset(siSteam, 'store.steampowered.com', 'Entertainment'),
  preset(siPatreon, 'patreon.com', 'Entertainment'),
  preset(siGoogledrive, 'drive.google.com', 'Cloud storage'),
  preset(siGmail, 'mail.google.com', 'Productivity'),
  preset(siVercel, 'vercel.com', 'Productivity'),
  preset(siAppletv, 'tv.apple.com', 'Entertainment'),
  preset(siApplearcade, 'arcade.apple.com', 'Entertainment'),
  preset(siAsana, 'asana.com', 'Productivity'),
  preset(siAudible, 'audible.com', 'Entertainment'),
  preset(siBilibili, 'bilibili.com', 'Entertainment'),
  preset(siBitwarden, 'bitwarden.com', 'Productivity'),
  preset(siClaude, 'claude.ai', 'Productivity'),
  preset(siClickup, 'clickup.com', 'Productivity'),
  preset(siCloudflare, 'cloudflare.com', 'Productivity'),
  preset(siCoursera, 'coursera.org', 'Productivity'),
  preset(siCursor, 'cursor.com', 'Productivity'),
  preset(siDeezer, 'deezer.com', 'Entertainment'),
  preset(siDigitalocean, 'digitalocean.com', 'Cloud storage'),
  preset(siEvernote, 'evernote.com', 'Productivity'),
  preset(siGitlab, 'gitlab.com', 'Productivity'),
  preset(siGrammarly, 'grammarly.com', 'Productivity'),
  preset(siHbomax, 'hbomax.com', 'Entertainment'),
  preset(siHeadspace, 'headspace.com', 'Other'),
  preset(siJetbrains, 'jetbrains.com', 'Productivity'),
  preset(siMedium, 'medium.com', 'Entertainment'),
  preset(siNewyorktimes, 'nytimes.com', 'Entertainment'),
  preset(siNeteasecloudmusic, 'music.163.com', 'Entertainment'),
  preset(siPerplexity, 'perplexity.ai', 'Productivity'),
  preset(siPlaystation, 'playstation.com', 'Entertainment'),
  preset(siPlex, 'plex.tv', 'Entertainment'),
  preset(siProtonmail, 'mail.proton.me', 'Productivity'),
  preset(siProtonvpn, 'protonvpn.com', 'Productivity'),
  preset(siRailway, 'railway.com', 'Productivity'),
  preset(siReplit, 'replit.com', 'Productivity'),
  preset(siShopify, 'shopify.com', 'Productivity'),
  preset(siSoundcloud, 'soundcloud.com', 'Entertainment'),
  preset(siStrava, 'strava.com', 'Other'),
  preset(siSupabase, 'supabase.com', 'Productivity'),
  preset(siTrello, 'trello.com', 'Productivity'),
  preset(siUdemy, 'udemy.com', 'Productivity'),
  preset(siWordpress, 'wordpress.com', 'Productivity'),
  preset(si1password, '1password.com', 'Productivity'),
].sort((a, b) => a.name.localeCompare(b.name))

const normalized = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
const entries = serviceTemplates.map((template) => ({ ...template, key: normalized(template.name) }))
const byName = [...entries].sort((a, b) => b.key.length - a.key.length)
const byWebsite = [...entries].sort((a, b) => b.domain.length - a.domain.length)

export function discoverIcon(name: string, website?: string) {
  const key = normalized(name)
  const match = byName.find((item) => key.startsWith(item.key))
  if (match) return match.icon
  const source = website || name
  const candidate = /^https?:\/\//i.test(source) ? source : 'https://' + source
  if (source.includes('.') && URL.canParse(candidate)) {
    const url = new URL(candidate)
    const address = url.hostname + url.pathname
    const found = byWebsite.find(
      (item) =>
        address.startsWith(item.domain + '/') ||
        address === item.domain ||
        url.hostname.endsWith('.' + item.domain),
    )
    if (found) return found.icon
  }
  return key.startsWith('google') ? siGoogle : undefined
}
