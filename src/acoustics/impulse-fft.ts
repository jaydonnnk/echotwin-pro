/** Splits a signal into its frequencies, and puts it back together. */

/** A list of complex numbers. The length must be a power of two. */
export type Complex = { re: Float64Array; im: Float64Array };

export const complex = (size: number): Complex => ({
  re: new Float64Array(size),
  im: new Float64Array(size),
});

/** The smallest power of two that holds `length` values. */
export const sizeFor = (length: number) =>
  2 ** Math.ceil(Math.log2(Math.max(2, length)));

/** The fast Fourier transform, in place. */
export function fft({ re, im }: Complex) {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  const half = size >> 1;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let i = 0; i < half; i++) {
    const angle = (-2 * Math.PI * i) / size;
    cos[i] = Math.cos(angle);
    sin[i] = Math.sin(angle);
  }
  for (let span = 1; span < size; span <<= 1) {
    const stride = half / span;
    for (let start = 0; start < size; start += span * 2) {
      for (let k = 0; k < span; k++) {
        const a = start + k;
        const b = a + span;
        const c = cos[k * stride];
        const s = sin[k * stride];
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** Undoes `fft`, in place. */
export function inverseFft({ re, im }: Complex) {
  // Swapping the two parts before and after turns the transform around.
  fft({ re: im, im: re });
  for (let i = 0; i < re.length; i++) {
    re[i] /= re.length;
    im[i] /= re.length;
  }
}
