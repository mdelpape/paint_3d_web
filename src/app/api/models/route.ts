import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

export async function GET() {
  const modelsDir = path.join(process.cwd(), 'public', 'models');

  try {
    const files = fs.readdirSync(modelsDir)
      .filter(f => f.toLowerCase().endsWith('.obj'));
    return NextResponse.json(files);
  } catch {
    return NextResponse.json([]);
  }
}
