import express from 'express'
import cors from 'cors'
import multer from 'multer'
import sharp from 'sharp'

const app = express()
const PORT = process.env.PORT || 5000

app.use(cors())
app.use(express.json())

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
})

async function analyzeImageStats(imageBuffer) {
  const image = sharp(imageBuffer)
  const metadata = await image.metadata()
  const stats = await image.stats()

  const avgBrightness = (stats.channels[0].mean + stats.channels[1].mean + stats.channels[2].mean) / 3
  const avgSaturation = Math.max(stats.channels[0].mean, stats.channels[1].mean, stats.channels[2].mean) - 
                       Math.min(stats.channels[0].mean, stats.channels[1].mean, stats.channels[2].mean)

  return {
    width: metadata.width,
    height: metadata.height,
    brightness: avgBrightness,
    saturation: avgSaturation,
    isLowQuality: metadata.width < 800 || metadata.height < 800,
    isDark: avgBrightness < 100,
    isLowSaturation: avgSaturation < 30
  }
}

async function enhanceImage(imageBuffer) {
  let image = sharp(imageBuffer)
  const analysis = await analyzeImageStats(imageBuffer)

  if (analysis.isLowQuality) {
    const scale = Math.max(1200 / analysis.width, 1200 / analysis.height, 1.5)
    image = image.resize({
      width: Math.round(analysis.width * scale),
      height: Math.round(analysis.height * scale),
      kernel: sharp.kernel.lanczos3
    })
  }

  let brightness = 1.0
  let saturation = 1.1
  let contrast = 1.15

  if (analysis.isDark) {
    brightness = 1.2
  } else if (analysis.brightness > 180) {
    brightness = 0.95
  }

  if (analysis.isLowSaturation) {
    saturation = 1.3
  }

  image = image
    .modulate({
      brightness: brightness,
      saturation: saturation
    })
    .linear(contrast, -(128 * contrast) + 128)
    .sharpen({ sigma: 1.0 })
    .normalize()

  return {
    buffer: await image.jpeg({ quality: 95 }).toBuffer(),
    analysis
  }
}

app.post('/api/enhance', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Fotoğraf yüklenmedi' })
    }

    console.log('Enhancing image...')
    const { buffer, analysis } = await enhanceImage(req.file.buffer)

    const analysisResult = {
      quality: analysis.isLowQuality ? 'Düşük - İyileştirildi' : 'İyi',
      enhancements: `Parlaklık: ${(analysis.brightness * 100 / 255).toFixed(0)}%, Renk iyileştirme, Keskinleştirme`,
      description: 'Fotoğrafınız otomatik olarak analiz edildi ve en iyi ayarlar uygulandı'
    }

    res.setHeader('X-Analysis-Result', encodeURIComponent(JSON.stringify(analysisResult)))
    res.setHeader('Content-Type', 'image/jpeg')
    res.send(buffer)

  } catch (error) {
    console.error('Enhancement error:', error)
    res.status(500).json({ error: 'Fotoğraf işlenirken bir hata oluştu' })
  }
})

app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Photo Enhancer API is running' })
})

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`)
  console.log('Upload endpoint: POST /api/enhance')
})
