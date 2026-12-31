/** Shared market catalog records used by host and browser. */

/** One skill inside a market repository's inventory. */
export interface MarketSkillItem {
  name: string
  description?: string
  descriptionZh?: string
}

/** One installable skill repository in the skills index. */
export interface MarketSkillRepo {
  id: string
  name: string
  nameZh?: string
  description: string
  descriptionZh?: string
  /** Long-form intro for the detail view (falls back to description). */
  detail?: string
  detailZh?: string
  url: string
  homepage?: string
  skillCount?: number
  /** Skill inventory for the market detail view. */
  skills?: MarketSkillItem[]
}

/** One installable server in the MCP index. */
export interface MarketMcpServer {
  id: string
  name: string
  nameZh?: string
  description: string
  descriptionZh?: string
  transport: 'stdio' | 'streamable-http'
  command?: string
  args?: string[]
  envKeys?: string[]
  url?: string
  homepage: string
  category?: string
  /** Runtime hint shown next to stdio commands (npx / uvx). */
  runtime?: string
  /** Tool names the server exposes, for the market detail view. */
  tools?: string[]
  /** Long-form intro for the detail view (falls back to description). */
  detail?: string
  detailZh?: string
}
