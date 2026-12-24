export const model = "gemini-3.8-flash-tts";

export async function synthesize(text: string, key: string, signal: AbortSignal, send = fetch) {
  const response = await send("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method:"POST", cache:"no-store", redirect:"error", signal,
    headers:{"content-type":"application/json","x-goog-api-key":key},
    body:JSON.stringify({model,store:false,input:[{type:"user_input",content:[{type:"text",text}]}],
      response_format:{type:"audio",mime_type:"audio/wav"}, generation_config:{speech_config:[{voice:"Kore"}]}}),
  });
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > 24000000) throw Error("Áudio indisponível.");
  const result = await response.json() as {steps?:{type:string;content?:{type:string;data?:string}[]}[];usage?:{total_tokens?:number}};
  const data = result.steps?.filter(s => s.type === "model_output").flatMap(s => s.content ?? []).find(c => c.type === "audio")?.data;
  if (!data || data.length > 22000000 || !data.startsWith("UklGR")) throw Error("Formato de áudio inválido.");
  return {data,totalTokens:result.usage?.total_tokens};
}
