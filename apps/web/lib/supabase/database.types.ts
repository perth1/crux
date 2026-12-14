
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "ai_conversations": {
                  Row: {
                    "created_at": string,"id": string,"portfolio_id": string | null,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"portfolio_id"?: string | null,"title": string,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"portfolio_id"?: string | null,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_conversations_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_conversations_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ai_messages": {
                  Row: {
                    "content": NonNullable<Json>,"conversation_id": string,"created_at": string,"id": string,"role": string,"tokens_in": number | null,"tokens_out": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "content": NonNullable<Json>,"conversation_id": string,"created_at"?: string,"id"?: string,"role": string,"tokens_in"?: number | null,"tokens_out"?: number | null
                  }
                  Update: {
                    "content"?: NonNullable<Json>,"conversation_id"?: string,"created_at"?: string,"id"?: string,"role"?: string,"tokens_in"?: number | null,"tokens_out"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "ai_conversations"
      referencedColumns: ["id"]
    }
                  ]
                },"analysis_runs": {
                  Row: {
                    "created_at": string,"data_as_of": string,"id": string,"name": string,"params": NonNullable<Json>,"portfolio_id": string,"result": NonNullable<Json>,"type": Database["public"]['Enums']["analysis_type"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"data_as_of": string,"id"?: string,"name": string,"params": NonNullable<Json>,"portfolio_id": string,"result": NonNullable<Json>,"type": Database["public"]['Enums']["analysis_type"]
                  }
                  Update: {
                    "created_at"?: string,"data_as_of"?: string,"id"?: string,"name"?: string,"params"?: NonNullable<Json>,"portfolio_id"?: string,"result"?: NonNullable<Json>,"type"?: Database["public"]['Enums']["analysis_type"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "analysis_runs_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    }
                  ]
                },"asset_class_overrides": {
                  Row: {
                    "asset_class": Database["public"]['Enums']["asset_class"],"asset_id": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_class": Database["public"]['Enums']["asset_class"],"asset_id": string,"created_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "asset_class"?: Database["public"]['Enums']["asset_class"],"asset_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "asset_class_overrides_asset_id_fkey"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "asset_class_overrides_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"assets": {
                  Row: {
                    "asset_class": Database["public"]['Enums']["asset_class"],"backfilled_from": string | null,"created_at": string,"currency": string,"display_symbol": string,"dividends_from": string | null,"exchange": string | null,"id": string,"is_active": boolean,"name": string,"provider_symbol": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_class": Database["public"]['Enums']["asset_class"],"backfilled_from"?: string | null,"created_at"?: string,"currency": string,"display_symbol": string,"dividends_from"?: string | null,"exchange"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"provider_symbol": string
                  }
                  Update: {
                    "asset_class"?: Database["public"]['Enums']["asset_class"],"backfilled_from"?: string | null,"created_at"?: string,"currency"?: string,"display_symbol"?: string,"dividends_from"?: string | null,"exchange"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"provider_symbol"?: string
                  }
                  Relationships: [
                    
                  ]
                },"dividends": {
                  Row: {
                    "amount": number,"asset_id": string,"ex_date": string,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"asset_id": string,"ex_date": string,"source"?: string
                  }
                  Update: {
                    "amount"?: number,"asset_id"?: string,"ex_date"?: string,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dividends_asset_id_fkey"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    }
                  ]
                },"fx_daily": {
                  Row: {
                    "date": string,"pair": string,"rate": number
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"pair": string,"rate": number
                  }
                  Update: {
                    "date"?: string,"pair"?: string,"rate"?: number
                  }
                  Relationships: [
                    
                  ]
                },"portfolio_snapshots": {
                  Row: {
                    "by_class": NonNullable<Json>,"date": string,"portfolio_id": string,"total_value_thb": number
                  }
                  ComputedFields: never
                  Insert: {
                    "by_class": NonNullable<Json>,"date": string,"portfolio_id": string,"total_value_thb": number
                  }
                  Update: {
                    "by_class"?: NonNullable<Json>,"date"?: string,"portfolio_id"?: string,"total_value_thb"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "portfolio_snapshots_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    }
                  ]
                },"portfolios": {
                  Row: {
                    "created_at": string,"description": string | null,"id": string,"is_archived": boolean,"is_demo": boolean,"name": string,"rebalance_band": number,"snapshots_stale_from": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_archived"?: boolean,"is_demo"?: boolean,"name": string,"rebalance_band"?: number,"snapshots_stale_from"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"description"?: string | null,"id"?: string,"is_archived"?: boolean,"is_demo"?: boolean,"name"?: string,"rebalance_band"?: number,"snapshots_stale_from"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "portfolios_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"prices_daily": {
                  Row: {
                    "adj_close": number,"asset_id": string,"close": number,"date": string,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "adj_close": number,"asset_id": string,"close": number,"date": string,"source"?: string
                  }
                  Update: {
                    "adj_close"?: number,"asset_id"?: string,"close"?: number,"date"?: string,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "prices_daily_asset_id_fkey"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "base_currency": string,"created_at": string,"display_name": string | null,"id": string,"risk_free_rate": number
                  }
                  ComputedFields: never
                  Insert: {
                    "base_currency"?: string,"created_at"?: string,"display_name"?: string | null,"id": string,"risk_free_rate"?: number
                  }
                  Update: {
                    "base_currency"?: string,"created_at"?: string,"display_name"?: string | null,"id"?: string,"risk_free_rate"?: number
                  }
                  Relationships: [
                    
                  ]
                },"splits": {
                  Row: {
                    "asset_id": string,"denominator": number,"ex_date": string,"numerator": number,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_id": string,"denominator": number,"ex_date": string,"numerator": number,"source"?: string
                  }
                  Update: {
                    "asset_id"?: string,"denominator"?: number,"ex_date"?: string,"numerator"?: number,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "splits_asset_id_fkey"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    }
                  ]
                },"target_allocations": {
                  Row: {
                    "asset_class": Database["public"]['Enums']["asset_class"] | null,"asset_id": string | null,"created_at": string,"id": string,"max_weight": number | null,"min_weight": number | null,"portfolio_id": string,"target_weight": number
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_class"?: Database["public"]['Enums']["asset_class"] | null,"asset_id"?: string | null,"created_at"?: string,"id"?: string,"max_weight"?: number | null,"min_weight"?: number | null,"portfolio_id": string,"target_weight": number
                  }
                  Update: {
                    "asset_class"?: Database["public"]['Enums']["asset_class"] | null,"asset_id"?: string | null,"created_at"?: string,"id"?: string,"max_weight"?: number | null,"min_weight"?: number | null,"portfolio_id"?: string,"target_weight"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "target_allocations_asset_id_fkey"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "target_allocations_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    }
                  ]
                },"transactions": {
                  Row: {
                    "amount": number,"asset_id": string,"created_at": string,"fee": number,"fx_rate_to_thb": number,"id": string,"is_auto": boolean,"note": string | null,"portfolio_id": string,"price": number,"quantity": number,"traded_at": string,"type": Database["public"]['Enums']["txn_type"]
                  }
                  ComputedFields: never
                  Insert: {
                    "amount"?: number,"asset_id": string,"created_at"?: string,"fee"?: number,"fx_rate_to_thb"?: number,"id"?: string,"is_auto"?: boolean,"note"?: string | null,"portfolio_id": string,"price"?: number,"quantity"?: number,"traded_at": string,"type": Database["public"]['Enums']["txn_type"]
                  }
                  Update: {
                    "amount"?: number,"asset_id"?: string,"created_at"?: string,"fee"?: number,"fx_rate_to_thb"?: number,"id"?: string,"is_auto"?: boolean,"note"?: string | null,"portfolio_id"?: string,"price"?: number,"quantity"?: number,"traded_at"?: string,"type"?: Database["public"]['Enums']["txn_type"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "transactions_asset_id_fkey"
      columns: ["asset_id"]
isOneToOne: false
      referencedRelation: "assets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transactions_portfolio_id_fkey"
      columns: ["portfolio_id"]
isOneToOne: false
      referencedRelation: "portfolios"
      referencedColumns: ["id"]
    }
                  ]
                },"usage_counters": {
                  Row: {
                    "bucket": string,"count": number,"user_id": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bucket": string,"count"?: number,"user_id": string,"window_start": string
                  }
                  Update: {
                    "bucket"?: string,"count"?: number,"user_id"?: string,"window_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "usage_counters_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "v_holdings": {
                  Row: {
                    "asset_id": string | null,"portfolio_id": string | null,"quantity": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_holdings_valued": {
                  Row: {
                    "asset_class": Database["public"]['Enums']["asset_class"],"asset_id": string | null,"currency": string,"display_symbol": string,"fx_date": string | null,"fx_rate": number | null,"market_value_thb": number | null,"name": string,"portfolio_id": string | null,"price": number | null,"price_date": string | null,"price_is_trade": boolean | null,"provider_symbol": string,"quantity": number | null,"weight": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"v_transaction_legs": {
                  Row: {
                    "asset_id": string | null,"portfolio_id": string | null,"quantity": number | null,"traded_date": string | null,"transaction_id": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "create_demo_portfolio":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"mark_snapshots_stale":
{ Args: { "p_from": string,"p_portfolio_id": string }; Returns: undefined
                           },
"purge_expired_demo_users":
{ Args: { "p_older_than"?: string }; Returns: number
                           },
"refresh_portfolio_snapshots":
{ Args: { "p_from"?: string,"p_portfolio_id": string }; Returns: number
                           },
"refresh_snapshots_for_asset":
{ Args: { "p_asset_id": string }; Returns: number
                           },
"refresh_snapshots_since":
{ Args: { "p_from": string }; Returns: number
                           },
"set_target_allocations":
{ Args: { "p_band": number,"p_portfolio_id": string,"p_targets": Json }; Returns: undefined
                           },
"use_quota":
{ Args: { "p_bucket": string,"p_consume"?: boolean }; Returns: {
              "allowed": boolean,"quota": number,"resets_at": string,"used": number
            }[]
                           }
          }
          Enums: {
            "analysis_type": "optimize"|"backtest"|"montecarlo"|"risk","asset_class": "th_equity"|"us_equity"|"bond"|"gold"|"crypto"|"cash","txn_type": "buy"|"sell"|"dividend"|"deposit"|"withdraw"|"fee"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "analysis_type": ["optimize", "backtest", "montecarlo", "risk"],"asset_class": ["th_equity", "us_equity", "bond", "gold", "crypto", "cash"],"txn_type": ["buy", "sell", "dividend", "deposit", "withdraw", "fee"]
          }
        }
} as const
