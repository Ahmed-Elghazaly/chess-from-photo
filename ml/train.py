"""Train the 13-class square classifier (empty + 6 white + 6 black pieces).

Training uses only the 'train' photos; 'val' picks the epoch; 'test' is never
looked at here (scripts/evaluate.ts measures it through the app's own code).
Exports BatchNorm-folded weights in the format src/vision/net.ts reads.
"""
import sys, json, math, time, struct, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
torch.set_num_threads(4); torch.manual_seed(1); np.random.seed(1)
CLASSES = '.PNBRQKpnbrqk'
D = np.load(sys.argv[1]); out_prefix = sys.argv[2]; EPOCHS = int(sys.argv[3]) if len(sys.argv) > 3 else 40
X = D['x']; Y = D['y'].astype(np.int64); SPL = D['splits'][D['img']]
VAR = D['variant'] if 'variant' in D.files else np.zeros(len(Y), np.int8)
# Train on every size variant of the training photos; select epochs on val at the app's working size only.
tr = np.where(SPL == 'train')[0]; va = np.where((SPL == 'val') & (VAR == 0))[0]
print('train', len(tr), 'val', len(va), 'classes', np.bincount(Y[tr], minlength=13))
Xt = torch.from_numpy(X).permute(0, 3, 1, 2).contiguous()  # uint8 N,3,BIG,BIG
BIG = X.shape[1]; SQ = BIG * 2 // 5; CROP = SQ * 3 // 2; OFF = (BIG - CROP) // 2
print('square px', SQ, 'crop', CROP)
Yt = torch.from_numpy(Y)
# Per-channel statistics from the original-size training crops (a fixed subsample keeps memory small).
_sub = tr[VAR[tr] == 0][::4]
mean = (Xt[_sub].float() / 255).mean(dim=(0, 2, 3)); std = (Xt[_sub].float() / 255).std(dim=(0, 2, 3))
print('mean', mean.tolist(), 'std', std.tolist())

def block(i, o): return [nn.Conv2d(i, o, 3, padding=1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True)]
class Net(nn.Module):
    def __init__(s):
        super().__init__()
        if CROP == 48:
            s.f = nn.Sequential(*block(3, 16), *block(16, 16), nn.MaxPool2d(2),
                                *block(16, 32), *block(32, 32), nn.MaxPool2d(2),
                                *block(32, 64), *block(64, 64), nn.MaxPool2d(2),
                                *block(64, 96))
        else:  # larger crops: pool right after the first layer
            s.f = nn.Sequential(*block(3, 16), nn.MaxPool2d(2),
                                *block(16, 32), *block(32, 32), nn.MaxPool2d(2),
                                *block(32, 64), *block(64, 64), nn.MaxPool2d(2),
                                *block(64, 96), *block(96, 96))
        s.drop = nn.Dropout(0.3); s.fc = nn.Linear(96, 13)
    def forward(s, x):
        x = (x - mean.view(1, 3, 1, 1)) / std.view(1, 3, 1, 1)
        return s.fc(s.drop(s.f(x).mean(dim=(2, 3))))

def center(xb):  # uint8 N,3,BIG,BIG -> float 0..1 N,3,CROP,CROP (exactly the app's crop)
    return xb[:, :, OFF:OFF + CROP, OFF:OFF + CROP].float() / 255

def augment(xb):
    n = xb.shape[0]; x = xb.float() / 255
    k = np.random.randint(4); x = torch.rot90(x, k, (2, 3))
    if np.random.rand() < 0.5: x = x.flip(3)
    ang = torch.empty(n).uniform_(-12, 12) * math.pi / 180
    sc = torch.empty(n).uniform_(0.88, 1.12)
    tx = torch.empty(n).uniform_(-3, 3) / 40; ty = torch.empty(n).uniform_(-3, 3) / 40
    r = CROP / BIG
    th = torch.zeros(n, 2, 3)
    th[:, 0, 0] = torch.cos(ang) * r / sc; th[:, 0, 1] = -torch.sin(ang) * r / sc; th[:, 0, 2] = tx
    th[:, 1, 0] = torch.sin(ang) * r / sc; th[:, 1, 1] = torch.cos(ang) * r / sc; th[:, 1, 2] = ty
    g = F.affine_grid(th, (n, 3, CROP, CROP), align_corners=False)
    x = F.grid_sample(x, g, mode='bilinear', padding_mode='border', align_corners=False)
    # low resolution
    m = torch.rand(n) < 0.3
    if m.any():
        f = float(np.random.uniform(1.5, 3.0)); s = max(8, int(CROP / f))
        x[m] = F.interpolate(F.interpolate(x[m], size=(s, s), mode='area'), size=(CROP, CROP), mode='bilinear', align_corners=False)
    # blur
    m = torch.rand(n) < 0.3
    if m.any():
        sig = float(np.random.uniform(0.4, 1.3)); ks = 5; t = torch.arange(ks) - 2
        k1 = torch.exp(-t.float() ** 2 / (2 * sig * sig)); k1 /= k1.sum()
        kk = (k1[:, None] * k1[None, :]).expand(3, 1, ks, ks)
        x[m] = F.conv2d(F.pad(x[m], (2, 2, 2, 2), mode='replicate'), kk, groups=3)
    # colour: brightness, contrast, saturation, white balance, gamma
    b = torch.empty(n, 1, 1, 1).uniform_(0.65, 1.35); c = torch.empty(n, 1, 1, 1).uniform_(0.7, 1.3)
    wb = torch.empty(n, 3, 1, 1).uniform_(0.88, 1.12); sat = torch.empty(n, 1, 1, 1).uniform_(0.6, 1.4)
    gm = x.mean(dim=(1, 2, 3), keepdim=True); gray = x.mean(dim=1, keepdim=True)
    x = gray + (x - gray) * sat
    x = (x - gm) * c + gm
    x = x * b * wb
    x = x.clamp(0, 1) ** torch.empty(n, 1, 1, 1).uniform_(0.8, 1.25)
    x = x + torch.randn_like(x) * float(np.random.uniform(0, 0.02))
    return x.clamp(0, 1)

net = Net()
print('params', sum(p.numel() for p in net.parameters()))
opt = torch.optim.AdamW(net.parameters(), lr=2e-3, weight_decay=5e-4)
pieces = tr[Y[tr] != 0]; empties = tr[Y[tr] == 0]
steps_per_epoch = (len(pieces) * 2) // 128
sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=3e-3, total_steps=max(1, EPOCHS * steps_per_epoch), pct_start=0.15)
best = (-1, None, -1)
RESUME = EPOCHS == 0
if RESUME:
    best = (float('nan'), torch.load(out_prefix + '.pt'), -1)

def evaluate(idx):
    net.eval(); correct = 0; logits = []
    with torch.no_grad():
        for i in range(0, len(idx), 512):
            j = idx[i:i + 512]; lo = net(center(Xt[j])); logits.append(lo); correct += (lo.argmax(1) == Yt[j]).sum().item()
    return correct / len(idx), torch.cat(logits)

for ep in range(EPOCHS):
    net.train(); t0 = time.time()
    # every piece once, plus as many randomly chosen empty squares
    idx = np.concatenate([pieces, np.random.choice(empties, len(pieces), replace=False)]); np.random.shuffle(idx)
    tot = 0; nb = 0
    for s in range(steps_per_epoch):
        j = idx[s * 128:(s + 1) * 128]
        x = augment(Xt[j]); y = Yt[j]
        loss = F.cross_entropy(net(x), y, label_smoothing=0.05)
        opt.zero_grad(); loss.backward(); opt.step(); sched.step(); tot += loss.item(); nb += 1
    acc, _ = evaluate(va)
    if acc >= best[0]: best = (acc, {k: v.clone() for k, v in net.state_dict().items()}, ep)
    print(f'epoch {ep} loss {tot / nb:.4f} val_acc {acc:.5f} ({time.time() - t0:.0f}s)', flush=True)

print('best val', best[0], 'epoch', best[2])
net.load_state_dict(best[1]); net.eval()
if not RESUME: torch.save(best[1], out_prefix + '.pt')
if RESUME: best = (evaluate(va)[0], best[1], -1)
torch.set_grad_enabled(False)

# ---- export: fold BN into conv; fold input normalisation into the first conv ----
layers = []; blobs = []
mods = list(net.f)
i = 0; first = True
while i < len(mods):
    m = mods[i]
    if isinstance(m, nn.Conv2d):
        bn = mods[i + 1]
        w = m.weight.detach().clone()  # O,I,3,3
        g = bn.weight / torch.sqrt(bn.running_var + bn.eps)
        b = bn.bias - bn.running_mean * g
        w = w * g.view(-1, 1, 1, 1)
        layers.append({'type': 'conv3x3_relu', 'in': m.in_channels, 'out': m.out_channels})
        blobs += [w.numpy().astype('<f4').ravel(), b.detach().numpy().astype('<f4').ravel()]
        i += 3
    elif isinstance(m, nn.MaxPool2d):
        layers.append({'type': 'maxpool2'}); i += 1
    else:
        raise RuntimeError(m)
layers.append({'type': 'global_avg_pool'})
layers.append({'type': 'dense', 'in': net.fc.in_features, 'out': 13})
blobs += [net.fc.weight.detach().numpy().astype('<f4').ravel(), net.fc.bias.detach().numpy().astype('<f4').ravel()]
flat = np.concatenate(blobs)
header = json.dumps({'format': 'boardshot-net-1', 'input': [3, CROP, CROP], 'square_px': SQ, 'mean': mean.tolist(), 'std': std.tolist(), 'classes': CLASSES, 'layers': layers,
                     'params': int(flat.size), 'val_accuracy': best[0], 'epoch': best[2], 'trained_on': 'train split (334 photos)'}).encode()
with open(out_prefix + '.bin', 'wb') as f:
    f.write(b'BSN1'); f.write(struct.pack('<I', len(header))); f.write(header)
    f.write(b'\0' * ((-(8 + len(header))) % 4)); f.write(flat.tobytes())
# golden examples for the TypeScript parity test: 26 val crops (2 per class) + logits
gold = []
for c in range(13):
    for j in va[Y[va] == c][:2]:
        x = center(Xt[j:j + 1])
        gold.append({'label': int(c), 'input': x.numpy().ravel().round(6).tolist(), 'logits': net(x)[0].tolist()})
json.dump(gold, open(out_prefix + '_golden.json', 'w'))
print('exported', flat.size, 'params')
