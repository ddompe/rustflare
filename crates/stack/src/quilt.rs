//! What the multi-point grid leaves in a picture: a step where the gridded area ends against the global stack (the border), and a
//! regular pattern at the grid's pitch (the checkerboard). The weight that fades the tiles into the global stack, and the two
//! measures of what is left of either (ADR 0036, amendment of 2026-12-11).
//!
//! The measures work on 4 x 4 blocks of the picture: a step of light across the outline is a few percent over tens of blocks, the
//! pattern at the pitch (72 px, 18 blocks) is a smooth wave: neither needs the pixels.

use crate::image::bin;

/// Where the sum of the boxes' weights over `per_ap` (the weight one point's frames give a pixel, 1 at a box's centre) reaches this
/// share, a pixel counts as covered by the grid.
pub const COVER_MIN: f32 = 0.02;
/// Where the coverage is below this the tiles fade out in proportion (a point left out for lack of detail leaves a hole the global stack fills).
pub const COVER_FULL: f32 = 0.5;
/// The tiles fade into the global stack over this many pixels, measured inward from the outline of the covered area (the weight of the
/// tiles is 0 on the outline, 1 this far in): a step against the global stack becomes a ramp the eye does not catch.
pub const RAMP_PX: f32 = 72.0;
const BLOCK: usize = 4;

/// Distance (in blocks) from each block to the nearest uncovered one; the frame's edge is not an outline.
fn distance_to_uncovered(cov: &[bool], w: usize, h: usize) -> Vec<f32> {
    let big = 1e6f32;
    let mut d: Vec<f32> = cov.iter().map(|&c| if c { big } else { 0.0 }).collect();
    let r2 = std::f32::consts::SQRT_2;
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            let mut v = d[i];
            if x > 0 { v = v.min(d[i - 1] + 1.0); }
            if y > 0 {
                v = v.min(d[i - w] + 1.0);
                if x > 0 { v = v.min(d[i - w - 1] + r2); }
                if x + 1 < w { v = v.min(d[i - w + 1] + r2); }
            }
            d[i] = v;
        }
    }
    for y in (0..h).rev() {
        for x in (0..w).rev() {
            let i = y * w + x;
            let mut v = d[i];
            if x + 1 < w { v = v.min(d[i + 1] + 1.0); }
            if y + 1 < h {
                v = v.min(d[i + w] + 1.0);
                if x + 1 < w { v = v.min(d[i + w + 1] + r2); }
                if x > 0 { v = v.min(d[i + w - 1] + r2); }
            }
            d[i] = v;
        }
    }
    d
}

/// The weight of the tiles in the finished picture, per pixel (0 = the global stack, 1 = the tiles): 0 where the grid does not reach, rising
/// smoothly to 1 over `RAMP_PX` inside the outline of the covered area. `cover` is the weight sum over `per_ap`, `w` x `h`.
pub fn tile_weight(cover: &[f32], w: usize, h: usize) -> Vec<f32> {
    let (bw, bh) = (w / BLOCK, h / BLOCK);
    if bw < 2 || bh < 2 {
        return cover.iter().map(|&c| if c >= COVER_MIN { 1.0 } else { 0.0 }).collect();
    }
    // a block is covered when all its pixels are (a block the outline passes through is not)
    let cb = bin(&cover.iter().map(|&c| if c >= COVER_MIN { 1.0 } else { 0.0 }).collect::<Vec<f32>>(), w, h, BLOCK);
    let covered: Vec<bool> = cb.d.iter().map(|&v| v > 0.999).collect();
    let dist = distance_to_uncovered(&covered, bw, bh);
    let tb: Vec<f32> = dist.iter().zip(&covered).map(|(&d, &c)| if c { let x = (d * BLOCK as f32 / RAMP_PX).clamp(0.0, 1.0); x * x * (3.0 - 2.0 * x) } else { 0.0 }).collect();
    let mut t = vec![0f32; w * h];
    for y in 0..h {
        let fy = ((y as f32 + 0.5) / BLOCK as f32 - 0.5).clamp(0.0, (bh - 1) as f32);
        let (y0, wy) = (fy.floor() as usize, fy - fy.floor());
        let y1 = (y0 + 1).min(bh - 1);
        for x in 0..w {
            let i = y * w + x;
            if cover[i] < COVER_MIN {
                continue;
            }
            let fx = ((x as f32 + 0.5) / BLOCK as f32 - 0.5).clamp(0.0, (bw - 1) as f32);
            let (x0, wx) = (fx.floor() as usize, fx - fx.floor());
            let x1 = (x0 + 1).min(bw - 1);
            let g = (cover[i] / COVER_FULL).clamp(0.0, 1.0);
            let v = (g * g * (3.0 - 2.0 * g)) * (tb[y0 * bw + x0] * (1.0 - wx) * (1.0 - wy) + tb[y0 * bw + x1] * wx * (1.0 - wy) + tb[y1 * bw + x0] * (1.0 - wx) * wy + tb[y1 * bw + x1] * wx * wy);
            t[i] = v;
        }
    }
    t
}

/// How much steeper the picture is across the lines where the grid's tiles hand over to each other than across the tile centres: the
/// seams of a patchwork, as a fraction of the level. `r` is the picture's level as a fraction (`w` x `h` blocks of `BLOCK` pixels), `mask`
/// where it counts, `pitch` the grid's pitch in blocks and `edge` the block where the first hand-over line lies (the line between block
/// `edge - 1` and `edge`; the others follow every `pitch` blocks). Across a line the level is compared 3 blocks apart (12 px), at the
/// centres the same: a smooth picture, however textured, steps as much at both, a patchwork steps more on the lines. The mean of the
/// two directions, 0 when the lines are no steeper.
pub fn seam_strength(r: &[f32], mask: &[bool], w: usize, h: usize, pitch: usize, edge: usize) -> f64 {
    if pitch < 4 || w < 3 * pitch || h < 3 * pitch {
        return 0.0;
    }
    let mut total = 0.0;
    for dir in 0..2 {
        let (len, lines) = if dir == 0 { (w, h) } else { (h, w) };
        let (mut on, mut non, mut off, mut noff) = (0.0f64, 0usize, 0.0f64, 0usize);
        for e in 2..len - 1 {
            let phase = (e + pitch * 8 - edge % pitch) % pitch;
            let (is_line, is_centre) = (phase == 0, phase == pitch / 2);
            if !is_line && !is_centre {
                continue;
            }
            for l in 0..lines {
                let at = |p: usize| if dir == 0 { l * w + p } else { p * w + l };
                let (i0, i1) = (at(e - 2), at(e + 1));
                if mask[i0] && mask[i1] {
                    let d = (r[i1] - r[i0]).abs() as f64;
                    if is_line { on += d; non += 1; } else { off += d; noff += 1; }
                }
            }
        }
        if non >= 100 && noff >= 100 {
            total += (on / non as f64 - off / noff as f64).max(0.0);
        }
    }
    total / 2.0
}

/// The ratio of the finished picture to the global stack, over the 4 x 4 blocks both cover (valid), with the trend taken out: used by
/// both measures.
pub struct Measures {
    /// The step in light between the tiles' area and the global stack just across its outline (|mean ratio just inside - just outside|,
    /// as a fraction): 0 when the finished picture has the global stack's level on both sides.
    pub border: f64,
    /// How much steeper the finished picture's level is across the lines where tiles hand over than across tile centres (`seam_strength`), as a fraction.
    pub grid: f64,
}

/// Measure the finished picture `fin` against the global stack `glob` it was blended with, from the grid's coverage `cover` (weight sum
/// over `per_ap`), where `valid` (full size) says the picture has signal; `pitch` is the grid's pitch in pixels and `first_centre` where its first point's centre is.
pub fn measure_grid(fin: &[f32], glob: &[f32], cover: &[f32], valid: &[bool], w: usize, h: usize, pitch: f64, first_centre: f64) -> Option<Measures> {
    let (bw, bh) = (w / BLOCK, h / BLOCK);
    if bw < 8 || bh < 8 {
        return None;
    }
    let (f4, g4) = (bin(fin, w, h, BLOCK), bin(glob, w, h, BLOCK));
    let c4 = bin(cover, w, h, BLOCK);
    let v4: Vec<bool> = {
        let vf = bin(&valid.iter().map(|&v| if v { 1.0 } else { 0.0 }).collect::<Vec<f32>>(), w, h, BLOCK);
        vf.d.iter().map(|&v| v > 0.999).collect()
    };
    // only where the global stack is smooth over 3 x 3 blocks: at a limb or a filament a shift of a pixel or two between a tile and the global
    // stack is a difference of light too, and it is not a step of the level
    let flat: Vec<bool> = (0..bw * bh).map(|i| {
        let (x, y) = (i % bw, i / bw);
        if x == 0 || y == 0 || x + 1 >= bw || y + 1 >= bh { return false; }
        let (mut lo, mut hi) = (f32::MAX, f32::MIN);
        for dy in 0..3 { for dx in 0..3 { let v = g4.d[(y + dy - 1) * bw + x + dx - 1]; lo = lo.min(v); hi = hi.max(v); } }
        lo > 0.0 && hi / lo < 1.06
    }).collect();
    let v4: Vec<bool> = v4.iter().zip(&flat).map(|(&a, &b)| a && b).collect();
    let r: Vec<f32> = f4.d.iter().zip(&g4.d).map(|(&a, &b)| if b > 0.0 { a / b - 1.0 } else { 0.0 }).collect();
    let covered: Vec<bool> = c4.d.iter().map(|&c| c >= COVER_MIN).collect();
    let dist_in = distance_to_uncovered(&covered, bw, bh);
    let uncovered: Vec<bool> = covered.iter().map(|&c| !c).collect();
    let dist_out = distance_to_uncovered(&uncovered, bw, bh);
    let band = 10.0f32; // blocks: 40 px each side of the outline
    let (mut si, mut ni, mut so, mut no) = (0.0f64, 0usize, 0.0f64, 0usize);
    for i in 0..bw * bh {
        if !v4[i] {
            continue;
        }
        if covered[i] && dist_in[i] <= band && dist_in[i] > 1.0 {
            si += r[i] as f64;
            ni += 1;
        } else if !covered[i] && dist_out[i] <= band {
            so += r[i] as f64;
            no += 1;
        }
    }
    let border = if ni >= 40 && no >= 40 { (si / ni as f64 - so / no as f64).abs() } else { 0.0 };
    // the seams: where the tiles carry everything (well inside the area)
    let pb = (pitch / BLOCK as f64).round() as usize;
    let inner: Vec<bool> = (0..bw * bh).map(|i| v4[i] && covered[i] && dist_in[i] > pb as f32).collect();
    let grid = seam_strength(&r, &inner, bw, bh, pb, ((first_centre + pitch / 2.0) / BLOCK as f64).round() as usize);
    Some(Measures { border, grid })
}

/// The default grid as the stacker lays it on a full-resolution picture: a point every `GRID_PITCH` pixels from `GRID_FIRST`, a box of
/// `GRID_BOX` pixels (the stacker's `ap_half` 24 and bin 2; a stack made with other settings has another grid and this estimate is blind to it).
pub const GRID_FIRST: usize = 48;
pub const GRID_PITCH: usize = 72;
pub const GRID_BOX: usize = 96;

/// The step in light across the outline of the multi-point grid, estimated from the finished picture alone (a stack the stacker did not
/// measure, or measured before this existed). The default grid is laid on the picture (a point where its whole box lies on signal; the
/// stacker also drops points with no detail, which this cannot see), and along every straight stretch of the outline the log of the 4 x 4
/// block level just inside (9 blocks) is taken from that just outside (the disc outside the boxes, ditto); the median of all those steps.
/// Over the owner's 492 stacks of 2026-12-09 a stack the eye calls patchy steps 3.3 to 17 % (median 5.5), the others 2.3 to 3.6 % (median
/// 2.9: the limb and the glow around it): see ADR 0036. `None` when the outline has fewer than 20 straight stretches (a picture with no
/// edge, or one the grid covers entirely).
pub fn border_step_from_picture(w: usize, h: usize, data: &[f32]) -> Option<f64> {
    if data.len() != w * h || w < 2 * GRID_FIRST + GRID_BOX || h < 2 * GRID_FIRST + GRID_BOX {
        return None;
    }
    let mut sample: Vec<f32> = data.iter().step_by(11).copied().filter(|v| v.is_finite()).collect();
    if sample.len() < 100 {
        return None;
    }
    sample.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let floor = 0.3 * sample[(sample.len() - 1) * 99 / 100];
    if floor <= 0.0 {
        return None;
    }
    let (bw, bh) = (w / BLOCK, h / BLOCK);
    // a block counts as signal when its corner pixel does, shrunk by 4 blocks (16 px: the stacker's own margin)
    let sub = crate::image::Img { w: bw, h: bh, d: (0..bw * bh).map(|i| data[(i / bw) * BLOCK * w + (i % bw) * BLOCK]).collect() };
    let valid = crate::image::valid_mask(&sub, floor, 4);
    let mut cov = vec![false; bw * bh];
    let half = GRID_BOX / 2;
    let mut cy = GRID_FIRST;
    while cy + half <= h {
        let mut cx = GRID_FIRST;
        while cx + half <= w {
            let (y0, y1, x0, x1) = ((cy - half) / BLOCK, (cy + half) / BLOCK, (cx - half) / BLOCK, (cx + half) / BLOCK);
            if y1 <= bh && x1 <= bw && (y0..y1).all(|y| (x0..x1).all(|x| valid[y * bw + x])) {
                for y in y0..y1 {
                    cov[y * bw + x0..y * bw + x1].iter_mut().for_each(|c| *c = true);
                }
            }
            cx += GRID_PITCH;
        }
        cy += GRID_PITCH;
    }
    if cov.iter().filter(|&&c| c).count() < 400 {
        return None;
    }
    let b = bin(data, w, h, BLOCK);
    let lv: Vec<f32> = b.d.iter().map(|&v| v.max(1e-9).ln()).collect();
    let on: Vec<bool> = b.d.iter().map(|&v| v > floor).collect();
    let mut steps: Vec<f32> = Vec::new();
    for dir in 0..2 {
        // dir 0: along rows (the outline's vertical stretches); dir 1: along columns
        let (len, lines) = if dir == 0 { (bw, bh) } else { (bh, bw) };
        let at = |l: usize, p: usize| if dir == 0 { l * bw + p } else { p * bw + l };
        for l in 3..lines.saturating_sub(3) {
            for x in 12..len.saturating_sub(12) {
                let (a, c) = (cov[at(l, x - 1)], cov[at(l, x)]);
                if a == c || cov[at(l - 3, x - 1)] == cov[at(l - 3, x)] || cov[at(l + 3, x - 1)] == cov[at(l + 3, x)] {
                    continue;
                }
                let (ins, out) = if a { (x - 10..x - 1, x + 1..x + 10) } else { (x + 1..x + 10, x - 10..x - 1) };
                if ins.clone().all(|p| cov[at(l, p)]) && out.clone().all(|p| !cov[at(l, p)] && on[at(l, p)]) {
                    let mean = |r: std::ops::Range<usize>| r.map(|p| lv[at(l, p)]).sum::<f32>() / 9.0;
                    steps.push(mean(ins) - mean(out));
                }
            }
        }
    }
    if steps.len() < 20 {
        return None;
    }
    steps.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    Some(steps[steps.len() / 2] as f64)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 1-D sum of Hann windows `side` wide placed every `pitch`, over one pitch: (smallest, largest).
    fn hann_sum_range(side: usize, pitch: usize) -> (f32, f32) {
        let hann = |i: i32| if i < 0 || i >= side as i32 { 0.0 } else { (std::f32::consts::PI * (i as f32 + 0.5) / side as f32).sin().powi(2) };
        let sums: Vec<f32> = (0..pitch as i32).map(|x| (-4..=4).map(|k| hann(x + k * pitch as i32)).sum()).collect();
        (sums.iter().cloned().fold(f32::MAX, f32::min), sums.iter().cloned().fold(f32::MIN, f32::max))
    }

    #[test]
    fn boxes_a_pitch_of_three_quarters_of_their_side_do_not_add_up_to_a_constant_and_twice_the_pitch_does() {
        // the old blend: boxes of 96 px every 72 px: the weight a pixel gets from them runs from 0.29 to 1 in a line, 0.09 to 1 in a plane,
        // so the global stack that was added with a fixed weight showed through 2 to 19 % of the time, and the tiles handed over to each other
        // within a quarter of their side
        let (lo, hi) = hann_sum_range(96, 72);
        assert!(lo < 0.3 && hi > 0.99, "{lo} {hi}");
        // boxes of 144 px (twice the pitch): exactly one everywhere
        let (lo, hi) = hann_sum_range(144, 72);
        assert!((lo - 1.0).abs() < 1e-5 && (hi - 1.0).abs() < 1e-5, "{lo} {hi}");
    }

    #[test]
    fn the_border_is_the_step_across_the_outline_and_seams_are_steps_on_the_lines_between_tiles() {
        let (w, h) = (640, 480);
        let cover: Vec<f32> = (0..w * h).map(|i| if (i % w) >= 160 && (i % w) < 520 && (i / w) >= 120 && (i / w) < 400 { 1.0 } else { 0.0 }).collect();
        let valid = vec![true; w * h];
        let glob: Vec<f32> = (0..w * h).map(|i| 1000.0 + ((i % w) as f32 * 0.01)).collect();
        // the tiles 5 % dark: a step of 5 % across the outline
        let fin: Vec<f32> = glob.iter().zip(&cover).map(|(g, c)| if *c > 0.0 { g * 0.95 } else { *g }).collect();
        let m = measure_grid(&fin, &glob, &cover, &valid, w, h, 72.0, 48.0).unwrap();
        assert!((m.border - 0.05).abs() < 0.01, "{}", m.border);
        // the same picture as the global stack: nothing
        let m = measure_grid(&glob, &glob, &cover, &valid, w, h, 72.0, 48.0).unwrap();
        assert!(m.border < 1e-6 && m.grid < 1e-6, "{} {}", m.border, m.grid);
        // squares of different light between lines every 72 px starting 84 px in (the old hard-edged tiles), and the same levels handed over
        // smoothly across 72 px: the seams are far steeper in the first
        let cover = vec![1.0f32; w * h];
        let level = |i: usize| { let (x, y) = ((i % w) as f32, (i / w) as f32); let (a, b) = (((x - 84.0) / 72.0).floor(), ((y - 84.0) / 72.0).floor()); 1.0 + 0.04 * (((a * 7.0 + b * 13.0) as i32 % 5) as f32 - 2.0) / 2.0 };
        let hard: Vec<f32> = (0..w * h).map(|i| 1000.0 * level(i)).collect();
        let soft: Vec<f32> = { let b = crate::image::box_blur(&hard, w, h, 30); b };
        let (a, c) = (measure_grid(&hard, &glob, &cover, &valid, w, h, 72.0, 48.0).unwrap(), measure_grid(&soft, &glob, &cover, &valid, w, h, 72.0, 48.0).unwrap());
        assert!(a.grid > 3.0 * c.grid && a.grid > 0.004, "hard {} soft {}", a.grid, c.grid);
    }

    #[test]
    fn a_ramp_runs_from_nothing_on_the_outline_to_one_well_inside() {
        let (w, h) = (400, 240);
        let cover: Vec<f32> = (0..w * h).map(|i| if i % w >= 100 && i % w < 360 { 0.5 } else { 0.0 }).collect();
        let t = tile_weight(&cover, w, h);
        let row = |x: usize| t[120 * w + x];
        assert_eq!(row(50), 0.0);
        assert!(row(104) < 0.05 && row(140) > 0.2 && row(140) < 0.8, "{} {}", row(104), row(140));
        assert!(row(200) > 0.999);
        // the frame's own edge is not an outline
        let cover = vec![0.5f32; w * h];
        assert!(tile_weight(&cover, w, h).iter().all(|&v| v > 0.999));
    }
}
