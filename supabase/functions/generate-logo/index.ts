
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { InferenceClient } from 'https://esm.sh/@huggingface/inference@4.13.28'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {status, headers:{...corsHeaders,'Content-Type':'application/json'}})
  if (req.method !== 'POST') return json(405, {error:'Method not allowed'})
  const authorization = req.headers.get('Authorization')
  if (!authorization) return json(401, {error:'Authentication required'})

  try {
    const session = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {headers:{Authorization:authorization,apikey:Deno.env.get('SUPABASE_ANON_KEY') ?? ''}})
    if (!session.ok) return json(401, {error:'Authentication required'})
    const { prompt } = await req.json()

    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) return json(400, {error:'Invalid prompt'})
    const token = Deno.env.get('HUGGING_FACE_ACCESS_TOKEN')
    if (!token) return json(503, {error:'Image service is not configured'})

    const hf = new InferenceClient(token)

    const image = await hf.textToImage({
      inputs: prompt,
      model: 'black-forest-labs/FLUX.1-schnell',
      provider: 'auto',
    })

    // Convert the blob to a base64 string
    const arrayBuffer = await image.arrayBuffer()
    const bytes = new Uint8Array(arrayBuffer)
    let binary = ''
    for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
    const base64 = btoa(binary)

    return new Response(
      JSON.stringify({ image: `data:${image.type || 'image/png'};base64,${base64}` }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (error) {
    console.error('Error:', error)
    return new Response(
      JSON.stringify({ error: 'Image generation failed. Please retry later.' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    )
  }
})
