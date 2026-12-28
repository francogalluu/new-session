"""El suegro, 63: Don Héctor. Balding, grey at the temples, a pressed white shirt for a Sunday in the yard. Head of one avatar on the
shirt-and-trousers body of another; only the skin is evened out and the eyes painted, the rest is the scans' own."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(192, 142, 116)

def head_tex(c):
    L, P, J = c.L, c.P, c.J; inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); ref = boxmask(K(120, 260, 550, 260, 520, 360, 150, 360), .01)
    m = (1 - inner) * smooth(.30, .42, L[..., 0]); c.hair = np.zeros_like(m)
    L = c.L = skintone(L, m, TONE, ref, .50, 1.05); weather(L, P, J, m, .85, 13, 1.0, 1.2); eyes(L, col(70, 52, 36))
    c.G = np.where(inner > .5, c.G, 30 + c.G * .5 + 24 * ball(P, J['MNose'] + [0, -.012, -.01], .02))

def body_tex(c):
    L, P, J = c.L, c.P, c.J; arm = c.arm_w; skin = smooth(.35, .6, blur(smooth(.030, .045, L[..., 1]) * smooth(.40, .5, L[..., 0]), 5)) * smooth(.3, .5, arm)
    sk = skintone(L, skin, TONE + np.array([-.010, .003, .004]), (skin * (c.hand_w < .5) + .3 * skin).astype('f4'), .42, 1.05); A = arms(c, sk, skin, .8, 31, hair=(.40, .006, .012), count=1400)
    c.L = (L * (1 - skin[..., None]) + A * skin[..., None]).astype('f4'); c.G = np.where(skin > .5, 24 + c.G * .8, c.G)

R = hombre(dict(id='suegro', body='Business_Male_06', head='Male_Adult_14', seed=41, face={'AU_04_BrowLowerer': .30, 'AU_12_LipCornerPuller': .08}, refine=[('g_head', .014, .7), ('g_body', .06, .5)], head_tex=head_tex, body_tex=body_tex,
    tones=[[.30, .004, .010]] * 6 + [[.42, .004, .010]] * 4))
