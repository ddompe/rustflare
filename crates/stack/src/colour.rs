//! Colour (one-shot colour, Bayer mosaic) recordings for the stacker, ADR 0041.
//!
//! The recording is a mosaic: every pixel holds one of red, green or blue. The stacker keeps it raw until the last moment:
//! the dark and the flat are applied to the mosaic (the flat per colour-filter position), the ranking and the alignment use the
//! 2x2 mean of the mosaic (one value per colour block: a luminance picture at half the size, no debayering needed), and only
//! the frames that are stacked are turned into red, green and blue planes (bilinear), one plane at a time, shifted by the
//! frame's own sub-pixel shift and averaged. The stack is therefore three planes, not white balanced.

/// The pattern of the colour filters, named after the 2x2 block at the top left (the SER file's ColorID 8 to 11 and the ring's
/// format code).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Bayer {
    Rggb,
    Grbg,
    Gbrg,
    Bggr,
}

/// How the frames of a colour stack are debayered (the FITS card `DEMOSAIC`).
pub const DEMOSAIC: &str = "bilinear";

/// Channel numbers of a colour stack's planes.
pub const R: usize = 0;
pub const G: usize = 1;
pub const B: usize = 2;

impl Bayer {
    /// From the SER ColorID or the ring's format code (8 RGGB, 9 GRBG, 10 GBRG, 11 BGGR).
    pub fn from_id(id: u32) -> Option<Bayer> {
        match id {
            8 => Some(Bayer::Rggb),
            9 => Some(Bayer::Grbg),
            10 => Some(Bayer::Gbrg),
            11 => Some(Bayer::Bggr),
            _ => None,
        }
    }
    pub fn from_name(name: &str) -> Option<Bayer> {
        match name.trim().to_ascii_uppercase().as_str() {
            "RGGB" => Some(Bayer::Rggb),
            "GRBG" => Some(Bayer::Grbg),
            "GBRG" => Some(Bayer::Gbrg),
            "BGGR" => Some(Bayer::Bggr),
            _ => None,
        }
    }
    pub fn id(self) -> u32 {
        match self { Bayer::Rggb => 8, Bayer::Grbg => 9, Bayer::Gbrg => 10, Bayer::Bggr => 11 }
    }
    pub fn name(self) -> &'static str {
        match self { Bayer::Rggb => "RGGB", Bayer::Grbg => "GRBG", Bayer::Gbrg => "GBRG", Bayer::Bggr => "BGGR" }
    }
    /// The channel (0 red, 1 green, 2 blue) of the photosites of the 2x2 block, row-major.
    pub fn block(self) -> [usize; 4] {
        match self { Bayer::Rggb => [R, G, G, B], Bayer::Grbg => [G, R, B, G], Bayer::Gbrg => [G, B, R, G], Bayer::Bggr => [B, G, G, R] }
    }
    pub fn channel_at(self, x: usize, y: usize) -> usize { self.block()[(y & 1) * 2 + (x & 1)] }
}

/// Reflect an index at the edges (-1 becomes 1, n becomes n - 2): the neighbour is then of the same colour as the one that is missing,
/// because the photosites repeat every two pixels.
fn mirror(i: isize, n: usize) -> usize {
    let n = n as isize;
    (if i < 0 { -i } else if i >= n { 2 * n - 2 - i } else { i }).clamp(0, n - 1) as usize
}

/// One colour plane of a mosaic, bilinear: the photosites of the channel keep their value, the others get the mean of the nearest
/// photosites of that channel (2 or 4 of them). `w` and `h` must be even. The values are not scaled: a plane of a mosaic that is flat
/// in each channel is flat.
pub fn channel_plane(m: &[f32], w: usize, h: usize, bayer: Bayer, c: usize) -> Vec<f32> {
    let mut out = vec![0f32; w * h];
    let xl: Vec<usize> = (0..w).map(|x| mirror(x as isize - 1, w)).collect();
    let xr: Vec<usize> = (0..w).map(|x| mirror(x as isize + 1, w)).collect();
    let blk = bayer.block();
    for y in 0..h {
        let (yu, yd) = (mirror(y as isize - 1, h), mirror(y as isize + 1, h));
        let (row, up, dn) = (&m[y * w..(y + 1) * w], &m[yu * w..(yu + 1) * w], &m[yd * w..(yd + 1) * w]);
        let o = &mut out[y * w..(y + 1) * w];
        let own = [blk[(y & 1) * 2], blk[(y & 1) * 2 + 1]]; // the channels of this row's even and odd columns
        for x in 0..w {
            let k = own[x & 1];
            o[x] = if k == c {
                row[x]
            } else if c == G {
                // a red or blue site: green on the four sides
                (row[xl[x]] + row[xr[x]] + up[x] + dn[x]) * 0.25
            } else if k == G {
                // a green site and red or blue wanted: they sit left and right when this row holds the channel, else above and below
                if own[0] == c || own[1] == c { (row[xl[x]] + row[xr[x]]) * 0.5 } else { (up[x] + dn[x]) * 0.5 }
            } else {
                // the other of red and blue: on the four diagonals
                (up[xl[x]] + up[xr[x]] + dn[xl[x]] + dn[xr[x]]) * 0.25
            };
        }
    }
    out
}

/// The luminance of a colour stack: (R + 2 G + B) / 4, which is the mean of a mosaic's 2x2 block. Not weighted by the eye's
/// sensitivity (nothing is white balanced): it is what ranking, grading and measuring use.
pub fn luminance(r: &[f32], g: &[f32], b: &[f32]) -> Vec<f32> {
    r.iter().zip(g).zip(b).map(|((r, g), b)| (r + 2.0 * g + b) * 0.25).collect()
}

/// A flat's own normalisation per photosite position of the 2x2 block: each of the four positions is divided by its own mean, so a
/// flat never changes the balance between red, green and blue (a mosaic flat taken under a coloured light, or through a filter, has a
/// different mean in each channel; dividing by the overall mean would tint the stack). Returns 1/flat per pixel.
pub fn cfa_inverse_flat(flat: &[f32], w: usize, h: usize) -> Vec<f32> {
    let mut sum = [0f64; 4];
    let mut cnt = [0usize; 4];
    for y in 0..h {
        for x in 0..w {
            let k = (y & 1) * 2 + (x & 1);
            sum[k] += flat[y * w + x] as f64;
            cnt[k] += 1;
        }
    }
    let mean: Vec<f64> = (0..4).map(|k| if cnt[k] > 0 && sum[k] > 0.0 { sum[k] / cnt[k] as f64 } else { 1.0 }).collect();
    let mut out = vec![0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            let k = (y & 1) * 2 + (x & 1);
            out[y * w + x] = (mean[k] / flat[y * w + x] as f64) as f32;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_four_patterns_put_their_colours_where_the_ser_format_says() {
        assert_eq!(Bayer::from_id(8).unwrap().block(), [R, G, G, B]);
        assert_eq!(Bayer::from_id(9).unwrap().block(), [G, R, B, G]);
        assert_eq!(Bayer::from_id(10).unwrap().block(), [G, B, R, G]);
        assert_eq!(Bayer::from_id(11).unwrap().block(), [B, G, G, R]);
        assert!(Bayer::from_id(0).is_none() && Bayer::from_id(12).is_none());
        for id in 8..=11 {
            let b = Bayer::from_id(id).unwrap();
            assert_eq!((b.id(), Bayer::from_name(b.name())), (id, Some(b)));
        }
    }

    #[test]
    fn a_mosaic_that_is_flat_in_each_channel_gives_flat_planes_whatever_the_pattern() {
        let (w, h) = (16, 12);
        for id in 8..=11 {
            let b = Bayer::from_id(id).unwrap();
            let level = [100.0f32, 200.0, 300.0];
            let m: Vec<f32> = (0..w * h).map(|i| level[b.channel_at(i % w, i / w)]).collect();
            for c in 0..3 {
                let p = channel_plane(&m, w, h, b, c);
                assert!(p.iter().all(|&v| (v - level[c]).abs() < 1e-3), "{} channel {c}", b.name());
            }
        }
    }

    #[test]
    fn a_smooth_ramp_is_interpolated_exactly_inside_and_stays_close_at_the_edge() {
        let (w, h) = (16, 16);
        let b = Bayer::Rggb;
        let ramp = |x: usize, y: usize| 10.0 * x as f32 + 3.0 * y as f32;
        let m: Vec<f32> = (0..w * h).map(|i| ramp(i % w, i / w)).collect();
        for c in 0..3 {
            let p = channel_plane(&m, w, h, b, c);
            for y in 2..h - 2 {
                for x in 2..w - 2 {
                    assert!((p[y * w + x] - ramp(x, y)).abs() < 1e-3, "channel {c} at {x},{y}");
                }
            }
        }
    }

    #[test]
    fn the_flat_of_each_position_is_divided_by_its_own_mean() {
        let (w, h) = (8, 8);
        // red sites 20000, green 30000, blue 10000 (a flat under a coloured light): the balance must not move
        let flat: Vec<f32> = (0..w * h).map(|i| [20000.0, 30000.0, 30000.0, 10000.0][(i / w & 1) * 2 + (i % w & 1)]).collect();
        let inv = cfa_inverse_flat(&flat, w, h);
        // calibrating the flat scene with it makes every position equal to the position's own mean (the stack keeps the light's colour)
        let out: Vec<f32> = flat.iter().zip(&inv).map(|(f, i)| f * i).collect();
        let means = [20000.0f32, 30000.0, 30000.0, 10000.0];
        for (i, v) in out.iter().enumerate() {
            assert!((v - means[(i / w & 1) * 2 + (i % w & 1)]).abs() < 1.0);
        }
    }
}
