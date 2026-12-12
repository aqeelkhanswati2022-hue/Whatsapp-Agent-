/* Agent tools. Add your own: a schema here + a case in runTool. */

export const TOOL_SCHEMAS = [
  {
    name: "get_time",
    description: "Current date and time in a given IANA timezone.",
    input_schema: {
      type: "object",
      properties: {
        timezone: { type: "string", description: "e.g. Asia/Karachi" },
      },
      required: ["timezone"],
    },
  },
  {
    name: "lookup_order",
    description: "Look up an order by its id. Replace with your real backend call.",
    input_schema: {
      type: "object",
      properties: { order_id: { type: "string" } },
      required: ["order_id"],
    },
  },
];

export async function runTool(name, input) {
  switch (name) {
    case "get_time":
      return {
        now: new Date().toLocaleString("en-GB", { timeZone: input.timezone }),
        timezone: input.timezone,
      };

    case "lookup_order": {
      // const r = await fetch(`https://your-api.example.com/orders/${input.order_id}`,
      //   { headers: { Authorization: `Bearer ${process.env.BACKEND_TOKEN}` } });
      // return r.json();
      return { order_id: input.order_id, status: "shipped", eta: "2 din" };
    }

    default:
      throw new Error(`unknown tool: ${name}`);
  }
}
