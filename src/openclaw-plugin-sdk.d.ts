declare module "openclaw/plugin-sdk/tool-plugin" {
  export type ToolContext = { signal?: AbortSignal };

  export type ToolDef<P, C, R> = {
    name: string;
    label: string;
    description: string;
    workspaceAccess?: false | true | "execute";
    parameters: unknown;
    outputSchema?: unknown;
    execute: (params: P, config: C, context: ToolContext) => Promise<R> | R;
  };

  export type ToolFactory = <P, C, R>(def: ToolDef<P, C, R>) => ToolDef<P, C, R>;

  export type DefineToolPluginInput<C> = {
    id: string;
    name: string;
    description: string;
    configSchema?: unknown;
    tools: (tool: ToolFactory) => ToolDef<unknown, C, unknown>[];
  };

  export function defineToolPlugin<C>(input: DefineToolPluginInput<C>): DefineToolPluginInput<C>;
}